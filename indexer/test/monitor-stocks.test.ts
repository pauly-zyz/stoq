import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, getAddress, type Address, type Log } from 'viem';
import { ISSUER_ABI, evaluate, evaluateIssuer, stockThresholds } from '../src/monitor.js';
import { MONITOR_ABI } from '../src/monitor.js';

const REG = '0xe10b6f6B275de231345c20D14Ab812db62151b00' as Address;
const TSLA = '0x322F0929c4625eD5bAd873c95208D54E1c003b2d' as Address;
const VAULT = '0xF1a0Bf48Fe7C3a9d739415E2117f8Ee42360507E' as Address;
const USER = '0x8366a39CC670B4001A1121B8F6A443A643e40951' as Address;
const ZERO = '0x0000000000000000000000000000000000000000' as Address;

function log(address: Address, topics: readonly unknown[], data: `0x${string}` = '0x'): Log {
  return { address, topics: topics as never, data, blockNumber: 1n, transactionHash: '0xab', logIndex: 0, blockHash: '0x', transactionIndex: 0, removed: false } as Log;
}
const ev = (name: string, args?: Record<string, unknown>) => encodeEventTopics({ abi: ISSUER_ABI, eventName: name as never, args: args as never });
const isVault = (a: string) => a === VAULT.toLowerCase();
const symbols = new Map([[TSLA.toLowerCase(), 'TSLA']]);

describe('stock monitoring', () => {
  it('converts a USD threshold to raw token units per stock', () => {
    const t = stockThresholds([{ address: TSLA, price: '250' }, { address: USER, price: null }], 5000);
    expect(t[TSLA]).toBe(20n * 10n ** 18n);
    expect(t[USER]).toBeUndefined();
  });

  it('flags a large stock withdrawal through the existing Withdrawn rule', () => {
    const topics = encodeEventTopics({ abi: MONITOR_ABI, eventName: 'Withdrawn', args: { token: TSLA, to: USER } });
    const data = encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }], [25n * 10n ** 18n, 0n, ZERO, 0n, 0n, 1n]);
    const alerts = evaluate([log(VAULT, topics, data)], { governance: [], largeWithdrawal: stockThresholds([{ address: TSLA, price: '250' }], 5000) });
    expect(alerts.map((a) => a.kind)).toEqual(['LargeWithdrawal']);
  });

  it('raises issuer actions that touch Stoq vaults, and ignores the rest', () => {
    const data = encodeAbiParameters([{ type: 'uint256' }], [3n * 10n ** 18n]);
    const alerts = evaluateIssuer(
      [
        log(REG, ev('Paused')),
        log(REG, ev('Blocked', { account: VAULT })),
        log(REG, ev('Blocked', { account: USER })), // not a vault: ignored
        log(TSLA, ev('Transfer', { from: VAULT, to: ZERO }), data), // adminBurn out of a vault
        log(TSLA, ev('Transfer', { from: USER, to: ZERO }), data), // ordinary redemption: ignored
        log(TSLA, ev('Paused')),
      ],
      REG,
      symbols,
      isVault,
    );
    expect(alerts.map((a) => [a.kind, a.severity])).toEqual([
      ['StockTransfersPaused', 'critical'],
      ['VaultBlockedByStockIssuer', 'critical'],
      ['StockBurnedFromVault', 'critical'],
      ['StockPaused', 'warning'],
    ]);
    expect(alerts[2]!.detail).toMatchObject({ vault: getAddress(VAULT), symbol: 'TSLA', amount: (3n * 10n ** 18n).toString() });
  });
});
