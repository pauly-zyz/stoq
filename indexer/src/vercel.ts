// Vercel serverless entry for the stateless indexer API (mounted at /api/indexer).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { withSubPath } from './subpath.js';
import { createPublicClient, defineChain, getAddress, http, isAddress, type Address } from 'viem';
import { createChainIndexHandler } from './serverless.js';
import { createStockSource } from './stocks.js';

const RPC = process.env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';
const CHAIN_ID = Number(process.env.CHAIN_ID || 4663);
const chain = defineChain({ id: CHAIN_ID, name: `chain-${CHAIN_ID}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } } });

const client = createPublicClient({ chain, transport: http(RPC), batch: { multicall: true } });
// Stock verification uses its own unbatched client (see stocks-vercel.ts).
const stocks = createStockSource({ client: createPublicClient({ chain, transport: http(RPC, { retryCount: 2 }) }), chainId: CHAIN_ID });

const handler = createChainIndexHandler({
  client: client as never,
  stocks: process.env.STOCKS === 'off' ? undefined : stocks,
  factory: getAddress(process.env.FACTORY_ADDRESS || '0x6F6A20Ce6262004705E4248531cBf9Cefa885600'),
  startBlock: BigInt(process.env.START_BLOCK || 138811249),
  tvlTokens: (process.env.TVL_TOKENS || '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168').split(',').map((s) => s.trim()).filter((a) => isAddress(a)).map((a) => getAddress(a) as Address),
  basePath: '/api/indexer',
});

export default function vercelIndexer(req: IncomingMessage, res: ServerResponse): Promise<void> {
  return handler(withSubPath(req), res);
}
