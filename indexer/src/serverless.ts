// Stateless indexer API for serverless hosting (Vercel). No database: every answer is read from the
// chain with eth_getLogs (in chunks under the RPC's 10M-block limit) and multicall, then cached by
// the CDN via Cache-Control. Same response shapes as api.ts for /stats and /vaults/:addr/events.
// Not available here: /burned (needs a full calldata scan of reverted transactions, see SPEC §12).
import { usdOf, type Stock } from './stocks.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { decodeEventLog, getAddress, isAddress, parseAbiItem, type Address, type Log, type PublicClient } from 'viem';
import { erc20Abi, stoqVaultAbi } from '@stoq/abi';

export interface ChainIndexOptions {
  client: PublicClient;
  /** Optional verified stock list with prices (see stocks.ts); adds stock holdings to /stats. Needs Multicall3. */
  stocks?: () => Promise<Stock[]>;
  factory: Address;
  startBlock: bigint;
  tvlTokens: Address[];
  basePath?: string;
  /** max blocks per eth_getLogs request */
  chunk?: bigint;
}

const VAULT_CREATED = parseAbiItem('event VaultCreated(address indexed vault, bytes32 root, bytes32 pubSeed)');
const WITHDRAWN = parseAbiItem(
  'event Withdrawn(address indexed token, address indexed to, uint256 amount, uint256 protocolFee, address relayer, uint256 relayerFee, uint256 leafIndex, uint256 nonce)',
);

const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x));

export function createChainIndexHandler(o: ChainIndexOptions) {
  const chunk = o.chunk ?? 9_000_000n;

  async function chunked<T>(from: bigint, fn: (from: bigint, to: bigint) => Promise<T[]>): Promise<{ items: T[]; head: bigint }> {
    const head = await o.client.getBlockNumber();
    const items: T[] = [];
    for (let a = from; a <= head; a += chunk) {
      const b = a + chunk - 1n < head ? a + chunk - 1n : head;
      items.push(...(await fn(a, b)));
    }
    return { items, head };
  }

  async function vaults(): Promise<{ list: { vault: Address; block: bigint }[]; head: bigint }> {
    const { items, head } = await chunked(o.startBlock, (fromBlock, toBlock) =>
      o.client.getLogs({ address: o.factory, event: VAULT_CREATED, fromBlock, toBlock }),
    );
    return { list: items.map((l) => ({ vault: getAddress(l.args.vault!), block: l.blockNumber! })), head };
  }

  async function stats() {
    const { list, head } = await vaults();
    const addrs = list.map((v) => v.vault);
    let withdrawals = 0;
    // One query per vault: this RPC allows ~10M blocks for a single address, but only 100k for an
    // address list and 30k with no address filter.
    for (let i = 0; i < addrs.length; i += 10) {
      const counts = await Promise.all(
        addrs.slice(i, i + 10).map(async (address) => (await chunked(o.startBlock, (fromBlock, toBlock) => o.client.getLogs({ address, event: WITHDRAWN, fromBlock, toBlock }))).items.length),
      );
      withdrawals += counts.reduce((a, b) => a + b, 0);
    }
    const tvl: Record<string, string> = { ETH: '0' };
    let eth = 0n;
    for (let i = 0; i < addrs.length; i += 300) {
      const batch = addrs.slice(i, i + 300);
      const balances = await Promise.all(batch.map((address) => o.client.getBalance({ address, blockNumber: head })));
      for (const b of balances) eth += b;
      for (const t of o.tvlTokens) {
        // the production client enables `batch.multicall`, so these are aggregated into Multicall3 calls
        const r = await Promise.all(batch.map((v) => o.client.readContract({ address: t, abi: erc20Abi, functionName: 'balanceOf', args: [v], blockNumber: head }).catch(() => 0n)));
        tvl[t] = (BigInt(tvl[t] ?? '0') + r.reduce((s, x) => s + x, 0n)).toString();
      }
    }
    tvl.ETH = eth.toString();
    for (const t of o.tvlTokens) tvl[t] ??= '0';
    return { vaults: list.length, withdrawals, tvl, stocks: await stockHoldings(addrs, head), indexedToBlock: head.toString() };
  }

  /** Sum of every verified stock token held by all vaults, valued at Robinhood's price. Null if unavailable. */
  async function stockHoldings(addrs: Address[], head: bigint) {
    if (!o.stocks) return null;
    try {
      return await sumStockHoldings(o.client, addrs, await o.stocks(), head);
    } catch (e) {
      console.error('stock holdings unavailable:', e instanceof Error ? e.message.slice(0, 160) : 'unknown');
      return null;
    }
  }

  async function events(vault: Address) {
    const created = await o.client.getLogs({ address: o.factory, event: VAULT_CREATED, args: { vault }, fromBlock: o.startBlock, toBlock: 'latest' }).catch(async () => {
      // range too large for one request: fall back to the chunked scan
      return (await chunked(o.startBlock, (fromBlock, toBlock) => o.client.getLogs({ address: o.factory, event: VAULT_CREATED, args: { vault }, fromBlock, toBlock }))).items;
    });
    if (created.length === 0) return null;
    const { items } = await chunked(created[0]!.blockNumber!, (fromBlock, toBlock) => o.client.getLogs({ address: vault, fromBlock, toBlock }));
    const blocks = new Map<bigint, number>();
    const out = [];
    for (const l of items as Log[]) {
      let ev: { eventName: string; args: Record<string, unknown> };
      try {
        ev = decodeEventLog({ abi: stoqVaultAbi, data: l.data, topics: l.topics }) as never;
      } catch {
        continue;
      }
      if (!blocks.has(l.blockNumber!)) blocks.set(l.blockNumber!, Number((await o.client.getBlock({ blockNumber: l.blockNumber! })).timestamp));
      out.push({ block: Number(l.blockNumber), tx: l.transactionHash, logIndex: l.logIndex, kind: ev.eventName, data: ev.args, timestamp: blocks.get(l.blockNumber!) });
    }
    return out.reverse().slice(0, 500);
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    res.setHeader('Content-Type', 'application/json');
    const send = (status: number, body: unknown, cacheSeconds = 0) => {
      res.statusCode = status;
      if (cacheSeconds > 0) res.setHeader('Cache-Control', `public, s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 5}`);
      res.end(json(body));
    };
    try {
      if (req.method !== 'GET') return send(405, { error: 'method not allowed' });
      let path = new URL(req.url ?? '/', 'http://x').pathname;
      if (o.basePath && path.startsWith(o.basePath)) path = path.slice(o.basePath.length) || '/';
      if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
      if (path === '/health') return send(200, { ok: true });
      if (path === '/stats') return send(200, await stats(), 60);
      const m = path.match(/^\/vaults\/(0x[0-9a-fA-F]{40})\/events$/);
      if (m && isAddress(m[1]!)) {
        const ev = await events(getAddress(m[1]!));
        return ev ? send(200, ev, 15) : send(404, { error: 'not a Stoq vault' });
      }
      return send(404, { error: 'not found' });
    } catch (e) {
      console.error('indexer api error:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
      return send(500, { error: 'internal error' });
    }
  };
}

/** Totals of each stock held across `owners` (Multicall3, 300 calls per request), valued in USD. */
export async function sumStockHoldings(client: PublicClient, owners: Address[], list: Stock[], blockNumber?: bigint) {
  const totals = new Map<Address, bigint>();
  const calls = owners.flatMap((v) => list.map((s) => ({ token: s.address, owner: v })));
  for (let i = 0; i < calls.length; i += 300) {
    const part = calls.slice(i, i + 300);
    const r = await client.multicall({
      allowFailure: true,
      blockNumber,
      contracts: part.map((c) => ({ address: c.token, abi: erc20Abi, functionName: 'balanceOf', args: [c.owner] }) as const),
    });
    r.forEach((x, k) => {
      if (x.status === 'success' && (x.result as bigint) > 0n) totals.set(part[k]!.token, (totals.get(part[k]!.token) ?? 0n) + (x.result as bigint));
    });
  }
  const holdings = list
    .filter((s) => totals.has(s.address))
    .map((s) => ({ symbol: s.symbol, name: s.name, address: s.address, amount: totals.get(s.address)!.toString(), usd: usdOf(totals.get(s.address)!, s.price).toFixed(2) }))
    .sort((a, b) => Number(b.usd) - Number(a.usd));
  return { usd: holdings.reduce((t, h) => t + Number(h.usd), 0).toFixed(2), tracked: list.length, holdings };
}
