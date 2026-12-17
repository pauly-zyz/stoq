// Vercel Cron entry: every 5 minutes, scan the previous aligned 5-minute window for large withdrawals
// and any governance event, and POST alerts to ALERT_WEBHOOK. Read-only; holds no keys.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPublicClient, defineChain, getAddress, http, type Address } from 'viem';
import { deliver, poll, pollIssuer, stockThresholds, type Alert } from './monitor.js';
import { createStockSource, ROBINHOOD_STOCK_BEACON, usdOf, type Stock } from './stocks.js';
import { blockWindow } from './monitor-window.js';

const RPC = process.env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';
const CHAIN_ID = Number(process.env.CHAIN_ID || 4663);
const chain = defineChain({ id: CHAIN_ID, name: `chain-${CHAIN_ID}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const client = createPublicClient({ chain, transport: http(RPC) });
const FACTORY = getAddress(process.env.FACTORY_ADDRESS || '0x6F6A20Ce6262004705E4248531cBf9Cefa885600');
const GOVERNANCE = (process.env.GOVERNANCE_ADDRESSES || '0x705047692aD56B5b0bb6BB2aC6d675B23344E5D5,0x5054c6343e1555DCdCad8A36f84970388ec8C2dA')
  .split(',')
  .map((a) => getAddress(a.trim())) as Address[];
// token=threshold in base units. Defaults: 0.5 ETH, 1,000 USDG.
const LARGE = Object.fromEntries(
  (process.env.LARGE_WITHDRAWAL || '0x0000000000000000000000000000000000000000=500000000000000000,0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168=1000000000')
    .split(',')
    .filter(Boolean)
    .map((kv) => {
      const [k = '', v = '0'] = kv.split('=');
      return [k.trim(), BigInt(v.trim())];
    }),
);
const WINDOW = 300n;
// Stocks: a withdrawal worth at least this many USD is "large" (Robinhood price at alert time).
const STOCK_LARGE_USD = Number(process.env.STOCK_LARGE_USD || 5000);
const stockSource = createStockSource({ client: createPublicClient({ chain, transport: http(RPC, { retryCount: 2 }) }), chainId: CHAIN_ID });
async function stocksOrEmpty(): Promise<Stock[]> {
  if (process.env.STOCKS === 'off') return [];
  try {
    return await stockSource();
  } catch (e) {
    console.error('stock list unavailable for monitoring:', e instanceof Error ? e.message.slice(0, 160) : 'unknown');
    return [];
  }
}
/** Name the stock and its USD value in large-withdrawal alerts. */
function annotate(alerts: Alert[], stocks: Stock[]): Alert[] {
  const by = new Map(stocks.map((s) => [s.address.toLowerCase(), s]));
  return alerts.map((a) => {
    const s = a.kind === 'LargeWithdrawal' ? by.get(String(a.detail.token).toLowerCase()) : undefined;
    return s ? { ...a, detail: { ...a.detail, symbol: s.symbol, usd: usdOf(BigInt(a.detail.amount ?? '0'), s.price).toFixed(2) } } : a;
  });
}
const START_BLOCK = BigInt(process.env.START_BLOCK || 138811249);

export default async function monitor(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) {
    res.statusCode = 401;
    res.end(JSON.stringify({ error: 'unauthorized' }));
    return;
  }
  try {
    if (new URL(req.url ?? '/', 'http://x').searchParams.get('test') === '1') {
      // Manual check that ALERT_WEBHOOK works. Only with a configured secret, so it cannot be used to spam the webhook.
      if (!secret) {
        res.statusCode = 403;
        res.end(JSON.stringify({ error: 'set CRON_SECRET to use test mode' }));
        return;
      }
      await deliver(process.env.ALERT_WEBHOOK, [{ severity: 'info', kind: 'TestAlert', address: FACTORY, tx: null, block: null, detail: { note: 'Stoq monitoring is connected. This is a test message.' } }]);
      res.statusCode = 200;
      res.end(JSON.stringify({ test: true, webhook: Boolean(process.env.ALERT_WEBHOOK) }));
      return;
    }
    const now = BigInt(Math.floor(Date.now() / 1000));
    const end = now - (now % WINDOW); // aligned: [end-300, end)
    const w = await blockWindow(client as never, end - WINDOW, end, START_BLOCK);
    const stocks = w ? await stocksOrEmpty() : [];
    const largeWithdrawal = { ...stockThresholds(stocks, STOCK_LARGE_USD), ...LARGE };
    const alerts = w
      ? [
          ...annotate(await poll(client as never, FACTORY, { governance: [FACTORY, ...GOVERNANCE], largeWithdrawal }, w.from, w.to), stocks),
          ...(stocks.length ? await pollIssuer(client as never, FACTORY, ROBINHOOD_STOCK_BEACON, stocks, w.from, w.to) : []),
        ]
      : [];
    await deliver(process.env.ALERT_WEBHOOK, alerts);
    res.statusCode = 200;
    res.end(JSON.stringify({ window: [String(end - WINDOW), String(end)], blocks: w ? [String(w.from), String(w.to)] : null, alerts: alerts.length, stocksWatched: stocks.length, webhook: Boolean(process.env.ALERT_WEBHOOK) }));
  } catch (e) {
    console.error('monitor error:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
    res.statusCode = 500;
    res.end(JSON.stringify({ error: 'internal error' }));
  }
}
