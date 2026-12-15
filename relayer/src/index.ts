import { createPublicClient, createWalletClient, defineChain, getAddress, http, isAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createRelayerServer } from './server.js';

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

const rpc = env('RPC_URL');
const chainId = Number(env('CHAIN_ID'));
const factory = env('FACTORY_ADDRESS');
if (!isAddress(factory)) throw new Error('FACTORY_ADDRESS invalid');
const account = privateKeyToAccount(env('RELAYER_PRIVATE_KEY') as `0x${string}`);
const deployer = process.env.DEPLOYER_ADDRESS;
if (deployer && getAddress(deployer) === account.address) {
  throw new Error('RELAYER_PRIVATE_KEY must not be the deployer key');
}
const chain = defineChain({ id: chainId, name: `chain-${chainId}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
const minFees = new Map<string, bigint>(Object.entries(JSON.parse(process.env.MIN_FEES || '{}') as Record<string, string>).map(([k, v]) => [k.toLowerCase(), BigInt(v)]));

const server = createRelayerServer({
  deps: {
    publicClient: createPublicClient({ chain, transport: http(rpc) }),
    walletClient: createWalletClient({ chain, account, transport: http(rpc) }),
    factory: getAddress(factory),
    chainId: BigInt(chainId),
    minFees,
  },
  rateLimitIp: Number(process.env.RATE_LIMIT_IP || 20),
  rateLimitVault: Number(process.env.RATE_LIMIT_VAULT || 5),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: process.env.TRUST_PROXY === '1',
});
const port = Number(process.env.PORT || 8787);
server.listen(port, () => console.log(`stoq relayer ${account.address} listening on :${port}`));
