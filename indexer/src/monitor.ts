// Stage 12 monitoring: alert on large withdrawals and on every governance / parameter change.
// Read-only: it only watches logs and POSTs a JSON alert to ALERT_WEBHOOK (Slack/Discord/PagerDuty-compatible).
import { decodeEventLog, getAddress, parseAbi, type Address, type Log, type PublicClient } from 'viem';

export const MONITOR_ABI = parseAbi([
  'event Withdrawn(address indexed token, address indexed to, uint256 amount, uint256 protocolFee, address relayer, uint256 relayerFee, uint256 leafIndex, uint256 nonce)',
  'event Queued(uint256 indexed id, bytes32 indexed innerTag, bytes32 innerPayload, uint256 executeAfter, uint256 leafIndex, uint256 nonce)',
  'event ParamsProposed(uint256 feeBps, address indexed feeRecipient, address indexed feeDiscount, uint256 eta)',
  'event ParamsCancelled()',
  'event ParamsApplied(uint256 feeBps, address indexed feeRecipient, address indexed feeDiscount)',
  'event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner)',
  'event OwnershipTransferred(address indexed previousOwner, address indexed newOwner)',
  'event EmergencyScheduled(uint256 eta)',
  'event EmergencyCancelled()',
  'event EmergencyActivated()',
  'event CallScheduled(bytes32 indexed id, uint256 indexed index, address target, uint256 value, bytes data, bytes32 predecessor, uint256 delay)',
  'event CallExecuted(bytes32 indexed id, uint256 indexed index, address target, uint256 value, bytes data)',
  'event MinDelayChange(uint256 oldDuration, uint256 newDuration)',
]);

export type Severity = 'info' | 'warning' | 'critical';
export interface Alert {
  severity: Severity;
  kind: string;
  address: Address;
  tx: `0x${string}` | null;
  block: string | null;
  detail: Record<string, string>;
}

export interface MonitorConfig {
  /** Governance contracts (factory, registry, timelock): every event from them is alerted. */
  governance: Address[];
  /** Per-token "large withdrawal" threshold in base units. Token address(0) = ETH. */
  largeWithdrawal: Record<string, bigint>;
}

const GOV_CRITICAL = new Set(['EmergencyScheduled', 'EmergencyActivated', 'OwnershipTransferStarted', 'OwnershipTransferred', 'MinDelayChange']);

const str = (v: unknown): string => (typeof v === 'bigint' ? v.toString() : String(v));

/** Pure: turn raw logs into alerts. Vault logs must already be filtered to real vaults (factory.isVault). */
export function evaluate(logs: Log[], cfg: MonitorConfig): Alert[] {
  const gov = new Set(cfg.governance.map((a) => a.toLowerCase()));
  const thresholds = new Map(Object.entries(cfg.largeWithdrawal).map(([k, v]) => [k.toLowerCase(), v]));
  const out: Alert[] = [];
  for (const log of logs) {
    let ev: { eventName: string; args: Record<string, unknown> };
    try {
      ev = decodeEventLog({ abi: MONITOR_ABI, data: log.data, topics: log.topics }) as never;
    } catch {
      continue;
    }
    const address = getAddress(log.address);
    const base = { address, tx: log.transactionHash, block: log.blockNumber?.toString() ?? null };
    const detail = Object.fromEntries(Object.entries(ev.args ?? {}).map(([k, v]) => [k, str(v)]));
    if (gov.has(address.toLowerCase())) {
      out.push({ ...base, kind: ev.eventName, severity: GOV_CRITICAL.has(ev.eventName) ? 'critical' : 'warning', detail });
      continue;
    }
    if (ev.eventName === 'Withdrawn') {
      const t = thresholds.get(String(ev.args.token).toLowerCase());
      if (t !== undefined && (ev.args.amount as bigint) >= t) out.push({ ...base, kind: 'LargeWithdrawal', severity: 'warning', detail });
    } else if (ev.eventName === 'Queued') {
      out.push({ ...base, kind: 'WithdrawalQueued', severity: 'info', detail });
    }
  }
  return out;
}

/** One polling step over [from, to]. Returns alerts; the caller delivers them. */
export async function poll(client: PublicClient, factory: Address, cfg: MonitorConfig, from: bigint, to: bigint): Promise<Alert[]> {
  const govLogs = cfg.governance.length ? await client.getLogs({ address: cfg.governance, fromBlock: from, toBlock: to }) : [];
  const vaultLogs = await client.getLogs({ events: [MONITOR_ABI[0], MONITOR_ABI[1]], fromBlock: from, toBlock: to });
  const isVault = new Map<string, boolean>();
  const real: Log[] = [];
  for (const l of vaultLogs) {
    const a = l.address.toLowerCase();
    if (!isVault.has(a)) {
      const ok = (await client.readContract({ address: factory, abi: parseAbi(['function isVault(address) view returns (bool)']), functionName: 'isVault', args: [l.address] })) as boolean;
      isVault.set(a, ok);
    }
    if (isVault.get(a)) real.push(l as Log);
  }
  return evaluate([...(govLogs as Log[]), ...real], cfg);
}

export async function deliver(webhook: string | undefined, alerts: Alert[]): Promise<void> {
  for (const a of alerts) {
    const text = `[stoq ${a.severity}] ${a.kind} @ ${a.address} tx=${a.tx} ${JSON.stringify(a.detail)}`;
    if (!webhook) {
      console.log(text);
      continue;
    }
    // `content` for Discord, `text` for Slack and most other chat webhooks.
    const r = await fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text.slice(0, 1900), text, alert: a }) });
    if (!r.ok) console.error(`alert webhook rejected the message: HTTP ${r.status}`);
  }
}

// ---------------------------------------------------------------- tokenized stocks (stage 8)
export const ISSUER_ABI = parseAbi([
  'event Blocked(address indexed account)',
  'event Unblocked(address indexed account)',
  'event Paused()',
  'event Unpaused()',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);

/** Per-stock "large withdrawal" thresholds in raw units for a USD amount at the current price. */
export function stockThresholds(stocks: { address: Address; price: string | null }[], usd: number): Record<string, bigint> {
  const out: Record<string, bigint> = {};
  for (const s of stocks) {
    const p = Number(s.price);
    if (!(p > 0)) continue;
    out[s.address] = BigInt(Math.floor((usd / p) * 1e6)) * 10n ** 12n; // tokens have 18 decimals
  }
  return out;
}

/**
 * Pure: issuer actions that affect Stoq vaults. `isVault` answers for addresses seen in the logs.
 * - registry Paused: every stock transfer stops (critical); Unpaused (info)
 * - registry Blocked/Unblocked of a vault (critical / info)
 * - stock Transfer from a vault to address(0): the issuer burned tokens out of a vault (critical) —
 *   a vault never burns on its own, so this can only be adminBurn.
 */
export function evaluateIssuer(logs: Log[], registry: Address, symbols: Map<string, string>, isVault: (a: string) => boolean): Alert[] {
  const out: Alert[] = [];
  for (const log of logs) {
    let ev: { eventName: string; args: Record<string, unknown> };
    try {
      ev = decodeEventLog({ abi: ISSUER_ABI, data: log.data, topics: log.topics }) as never;
    } catch {
      continue;
    }
    const address = getAddress(log.address);
    const base = { address, tx: log.transactionHash, block: log.blockNumber?.toString() ?? null };
    const fromRegistry = address.toLowerCase() === registry.toLowerCase();
    if (fromRegistry && ev.eventName === 'Paused') out.push({ ...base, kind: 'StockTransfersPaused', severity: 'critical', detail: { scope: 'all Robinhood stock tokens' } });
    else if (fromRegistry && ev.eventName === 'Unpaused') out.push({ ...base, kind: 'StockTransfersUnpaused', severity: 'info', detail: { scope: 'all Robinhood stock tokens' } });
    else if (fromRegistry && (ev.eventName === 'Blocked' || ev.eventName === 'Unblocked')) {
      const acct = String(ev.args.account);
      if (isVault(acct.toLowerCase())) out.push({ ...base, kind: ev.eventName === 'Blocked' ? 'VaultBlockedByStockIssuer' : 'VaultUnblockedByStockIssuer', severity: ev.eventName === 'Blocked' ? 'critical' : 'info', detail: { vault: getAddress(acct) } });
    } else if (!fromRegistry && ev.eventName === 'Paused') {
      out.push({ ...base, kind: 'StockPaused', severity: 'warning', detail: { token: address, symbol: symbols.get(address.toLowerCase()) ?? '?' } });
    } else if (!fromRegistry && ev.eventName === 'Transfer' && String(ev.args.to) === '0x0000000000000000000000000000000000000000') {
      const from = String(ev.args.from);
      if (isVault(from.toLowerCase())) out.push({ ...base, kind: 'StockBurnedFromVault', severity: 'critical', detail: { vault: getAddress(from), token: address, symbol: symbols.get(address.toLowerCase()) ?? '?', amount: str(ev.args.value) } });
    }
  }
  return out;
}

/** One polling step for issuer actions over [from, to] (keep the window under the RPC's 100k-block list limit). */
export async function pollIssuer(client: PublicClient, factory: Address, registry: Address, stocks: { address: Address; symbol: string }[], from: bigint, to: bigint): Promise<Alert[]> {
  const zero = '0x0000000000000000000000000000000000000000' as Address;
  const tokens = stocks.map((s) => s.address);
  const [reg, paused, burns] = await Promise.all([
    client.getLogs({ address: registry, events: [ISSUER_ABI[0], ISSUER_ABI[1], ISSUER_ABI[2], ISSUER_ABI[3]], fromBlock: from, toBlock: to }),
    tokens.length ? client.getLogs({ address: tokens, event: ISSUER_ABI[2], fromBlock: from, toBlock: to }) : Promise.resolve([]),
    tokens.length ? client.getLogs({ address: tokens, event: ISSUER_ABI[4], args: { to: zero }, fromBlock: from, toBlock: to }) : Promise.resolve([]),
  ]);
  const logs = [...reg, ...paused, ...burns] as Log[];
  const candidates = new Set<string>();
  for (const l of logs) {
    // topic[1] is `account` for Blocked/Unblocked and `from` for Transfer
    if (l.topics[1]) candidates.add(('0x' + l.topics[1].slice(26)).toLowerCase());
  }
  const vaults = new Set<string>();
  const abi = parseAbi(['function isVault(address) view returns (bool)']);
  for (const a of candidates) {
    if (await client.readContract({ address: factory, abi, functionName: 'isVault', args: [a as Address] })) vaults.add(a);
  }
  return evaluateIssuer(logs, registry, new Map(stocks.map((s) => [s.address.toLowerCase(), s.symbol])), (a) => vaults.has(a));
}
