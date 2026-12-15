import { createServer, type Server } from 'node:http';
import { getAddress, isAddress, type Address, type PublicClient } from 'viem';
import { erc20Abi } from '@stoq/abi';
import type { Db } from './db.js';

export interface ApiOptions {
  db: Db;
  client: PublicClient;
  tvlTokens: Address[];
  allowedOrigins: string[];
  tvlCacheMs?: number;
}

export function createApi(o: ApiOptions): Server {
  let tvlCache: { at: number; value: Record<string, string> } | null = null;

  async function tvl(): Promise<Record<string, string>> {
    if (tvlCache && Date.now() - tvlCache.at < (o.tvlCacheMs ?? 60_000)) return tvlCache.value;
    const vaults = (o.db.prepare('SELECT address FROM vaults').all() as { address: Address }[]).map((r) => r.address);
    const totals: Record<string, bigint> = { ETH: 0n };
    for (const t of o.tvlTokens) totals[t] = 0n;
    for (let i = 0; i < vaults.length; i += 50) {
      await Promise.all(
        vaults.slice(i, i + 50).map(async (v) => {
          totals.ETH! += await o.client.getBalance({ address: v });
          for (const t of o.tvlTokens) totals[t]! += await o.client.readContract({ address: t, abi: erc20Abi, functionName: 'balanceOf', args: [v] });
        }),
      );
    }
    const value = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v.toString()]));
    tvlCache = { at: Date.now(), value };
    return value;
  }

  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && o.allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Content-Type', 'application/json');
    const send = (s: number, b: unknown) => {
      res.statusCode = s;
      res.end(JSON.stringify(b));
    };
    try {
      if (req.method !== 'GET') return send(405, { error: 'method not allowed' });
      const url = new URL(req.url ?? '/', 'http://x');
      if (url.pathname === '/health') return send(200, { ok: true });
      if (url.pathname === '/stats') {
        const vaults = (o.db.prepare('SELECT COUNT(*) AS n FROM vaults').get() as { n: number }).n;
        const withdrawals = (o.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'Withdrawn'").get() as { n: number }).n;
        const cursor = (o.db.prepare("SELECT value FROM meta WHERE key = 'cursor'").get() as { value: string } | undefined)?.value ?? null;
        return send(200, { vaults, withdrawals, tvl: await tvl(), indexedToBlock: cursor });
      }
      const m = url.pathname.match(/^\/vaults\/(0x[0-9a-fA-F]{40})\/(events|burned)$/);
      if (m && isAddress(m[1]!)) {
        const vault = getAddress(m[1]!);
        if (m[2] === 'events') {
          const rows = o.db.prepare('SELECT block, tx, log_index AS logIndex, kind, data, timestamp FROM events WHERE vault = ? ORDER BY block DESC, log_index DESC LIMIT 500').all(vault) as { data: string }[];
          return send(200, rows.map((r) => ({ ...r, data: JSON.parse(r.data) })));
        }
        const ks = Number(url.searchParams.get('keySetIndex') ?? 0);
        const rows = o.db.prepare('SELECT leaf, tx, block, reverted FROM burned_leaves WHERE vault = ? AND key_set_index = ? ORDER BY leaf').all(vault, ks) as { reverted: number }[];
        return send(200, rows.map((r) => ({ ...r, reverted: r.reverted === 1 })));
      }
      return send(404, { error: 'not found' });
    } catch (e) {
      console.error('indexer api error:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
      return send(500, { error: 'internal error' });
    }
  });
}
