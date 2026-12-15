import { createPublicClient, defineChain, getAddress, http, isAddress, type Address } from 'viem';
import { openDb } from './db.js';
import { syncOnce } from './sync.js';
import { createApi } from './api.js';

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
const rpc = env('RPC_URL');
const chainId = Number(env('CHAIN_ID'));
const factory = env('FACTORY_ADDRESS');
if (!isAddress(factory)) throw new Error('FACTORY_ADDRESS invalid');
const chain = defineChain({ id: chainId, name: `chain-${chainId}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
const client = createPublicClient({ chain, transport: http(rpc) });
const db = openDb(process.env.DB_PATH || './stoq-index.sqlite');
const tvlTokens = (process.env.TVL_TOKENS || '').split(',').map((s) => s.trim()).filter((a) => isAddress(a)).map((a) => getAddress(a) as Address);

createApi({ db, client: client as never, tvlTokens, allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').filter(Boolean) }).listen(Number(process.env.PORT || 8788));

const opts = { factory: getAddress(factory), startBlock: BigInt(process.env.START_BLOCK || 0), scanCalldata: process.env.SCAN_CALLDATA !== '0' };
for (;;) {
  try {
    const head = await client.getBlockNumber();
    const cur = await syncOnce(client as never, db, opts);
    if (cur >= head) await new Promise((r) => setTimeout(r, 2000));
  } catch (e) {
    console.error('sync error:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
    await new Promise((r) => setTimeout(r, 5000));
  }
}
