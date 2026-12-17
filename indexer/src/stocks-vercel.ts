// Vercel function: GET /api/stocks -> verified Robinhood stock tokens on this chain, with prices.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPublicClient, defineChain, http } from 'viem';
import { createStockSource } from './stocks.js';

const RPC = process.env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';
const CHAIN_ID = Number(process.env.CHAIN_ID || 4663);
const chain = defineChain({ id: CHAIN_ID, name: `chain-${CHAIN_ID}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
// No JSON-RPC batching: the public RPC intermittently rejects whole batches; verification limits concurrency itself.
const client = createPublicClient({ chain, transport: http(RPC, { retryCount: 2 }) });
const load = createStockSource({ client, chainId: CHAIN_ID, api: process.env.RH_API });

export default async function stocks(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader('Content-Type', 'application/json');
  try {
    const list = await load();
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
