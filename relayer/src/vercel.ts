// Vercel serverless entry for the relayer (mounted at /api/relayer). Configuration comes from the
// Vercel project's environment variables; the key never appears in the repository.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { withSubPath } from './subpath.js';
import { createPublicClient, createWalletClient, defineChain, getAddress, http, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createRelayerHandler } from './server.js';

const RPC = process.env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';
const CHAIN_ID = Number(process.env.CHAIN_ID || 4663);
const FACTORY = getAddress(process.env.FACTORY_ADDRESS || '0x6F6A20Ce6262004705E4248531cBf9Cefa885600');
const DEPLOYER = process.env.DEPLOYER_ADDRESS || '0x751d325706151A7d16D8Df146082eE31C1078A40';

let handler: ((req: IncomingMessage, res: ServerResponse) => Promise<void>) | null = null;

function init() {
  const key = process.env.RELAYER_PRIVATE_KEY;
  if (!key) return null;
  const account = privateKeyToAccount(key as Hex);
  if (getAddress(DEPLOYER) === account.address) throw new Error('RELAYER_PRIVATE_KEY must not be the deployer key');
  const chain = defineChain({ id: CHAIN_ID, name: `chain-${CHAIN_ID}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
  const minFees = new Map<string, bigint>(
    Object.entries(JSON.parse(process.env.MIN_FEES || '{"0x0000000000000000000000000000000000000000":"20000000000000"}') as Record<string, string>).map(([k, v]) => [k.toLowerCase(), BigInt(v)]),
  );
  return createRelayerHandler({
    deps: {
      publicClient: createPublicClient({ chain, transport: http(RPC) }),
      walletClient: createWalletClient({ chain, account, transport: http(RPC) }),
      factory: FACTORY,
      chainId: BigInt(CHAIN_ID),
      minFees,
    },
    rateLimitIp: Number(process.env.RATE_LIMIT_IP || 20),
    rateLimitVault: Number(process.env.RATE_LIMIT_VAULT || 5),
    allowedOrigins: [], // same origin as the website: no CORS needed
    trustProxy: true, // Vercel sets X-Forwarded-For
    basePath: '/api/relayer',
  });
}

export default async function vercelRelayer(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    handler ??= init();
  } catch (e) {
    console.error('relayer init error:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
  }
  if (!handler) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'relayer not configured' }));
    return;
  }
  return handler(withSubPath(req), res);
}
