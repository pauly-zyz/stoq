// Vercel function: GET /api/stocks -> verified Robinhood stock tokens on this chain, with prices.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPublicClient, defineChain, getAddress, http, isAddress, type Address } from 'viem';
import { buildStockList, verifyStockAddresses, type RhAsset, type RhQuote } from './stocks.js';

const RPC = process.env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';
const CHAIN_ID = Number(process.env.CHAIN_ID || 4663);
const API = process.env.RH_API || 'https://api.robinhood.com/rhj';
const chain = defineChain({ id: CHAIN_ID, name: `chain-${CHAIN_ID}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
// No JSON-RPC batching: the public RPC intermittently rejects whole batches; verifyStockAddresses limits concurrency itself.
const client = createPublicClient({ chain, transport: http(RPC, { retryCount: 2 }) });

// Verified addresses are immutable facts about deployed code: cache them for the life of the instance.
const verifiedCache = new Set<string>();
const rejected = new Set<string>();

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

export default async function stocks(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader('Content-Type', 'application/json');
  try {
    const [{ assets }, prices] = await Promise.all([
      getJson<{ assets: RhAsset[] }>('/assets'),
      getJson<{ quotes: RhQuote[] }>('/prices').catch(() => ({ quotes: [] as RhQuote[] })),
    ]);
    const candidates = assets
      .flatMap((a) => a.deployments.filter((d) => d.chainId === CHAIN_ID && isAddress(d.contractAddress)).map((d) => getAddress(d.contractAddress) as Address))
      .filter((a) => !verifiedCache.has(a.toLowerCase()) && !rejected.has(a.toLowerCase()));
    if (candidates.length) {
      const { ok, bad } = await verifyStockAddresses(client, candidates, undefined, 12);
      ok.forEach((a) => verifiedCache.add(a));
      bad.forEach((a) => rejected.add(a));
    }
    const list = buildStockList(assets, prices.quotes, CHAIN_ID, verifiedCache);
    res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');
    res.statusCode = 200;
    res.end(JSON.stringify({ chainId: CHAIN_ID, source: 'api.robinhood.com/rhj (addresses verified on-chain)', stocks: list }));
  } catch (e) {
    console.error('stocks error:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
    res.setHeader('Cache-Control', 'no-store');
    res.statusCode = 502;
    res.end(JSON.stringify({ error: 'stock list unavailable' }));
  }
}
