import { createPublicClient, defineChain, getAddress, http, isAddress, type Address } from 'viem';
import { deliver, poll } from './monitor.js';

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
const rpc = env('RPC_URL');
const chain = defineChain({ id: Number(env('CHAIN_ID')), name: 'stoq', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
const client = createPublicClient({ chain, transport: http(rpc) });
const factory = getAddress(env('FACTORY_ADDRESS'));
const governance = [factory, ...(process.env.GOVERNANCE_ADDRESSES || '').split(',').filter((a) => isAddress(a.trim())).map((a) => getAddress(a.trim()))] as Address[];
// LARGE_WITHDRAWAL="0x0000000000000000000000000000000000000000=10000000000000000000,0xUSDG=50000000000"
const largeWithdrawal = Object.fromEntries((process.env.LARGE_WITHDRAWAL || '').split(',').filter(Boolean).map((kv) => { const [k = '', v = '0'] = kv.split('='); return [k.trim(), BigInt(v.trim())]; }));
let from = BigInt(process.env.START_BLOCK || (await client.getBlockNumber()));
for (;;) {
  try {
    const head = await client.getBlockNumber();
    if (head >= from) {
      const to = head - from > 2000n ? from + 2000n : head;
      await deliver(process.env.ALERT_WEBHOOK, await poll(client as never, factory, { governance, largeWithdrawal }, from, to));
      from = to + 1n;
    }
  } catch (e) {
    console.error('monitor error:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
  }
  await new Promise((r) => setTimeout(r, 4000));
}
