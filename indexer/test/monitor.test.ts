import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, pad, type Address, type Log } from 'viem';
import { evaluate, MONITOR_ABI } from '../src/monitor.js';

const VAULT = '0x1111111111111111111111111111111111111111' as Address;
const FACTORY = '0x2222222222222222222222222222222222222222' as Address;
const ETH = '0x0000000000000000000000000000000000000000' as Address;

function withdrawnLog(amount: bigint): Log {
  const topics = encodeEventTopics({ abi: MONITOR_ABI, eventName: 'Withdrawn', args: { token: ETH, to: VAULT } });
  const data = encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
    [amount, 0n, ETH, 0n, 3n, 4n],
  );
  return { address: VAULT, topics, data, blockNumber: 1n, transactionHash: pad('0x01'), logIndex: 0 } as unknown as Log;
}

function proposedLog(): Log {
  const topics = encodeEventTopics({ abi: MONITOR_ABI, eventName: 'ParamsProposed', args: { feeRecipient: VAULT, feeDiscount: ETH } });
  const data = encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [50n, 123n]);
  return { address: FACTORY, topics, data, blockNumber: 2n, transactionHash: pad('0x02'), logIndex: 0 } as unknown as Log;
}

function emergencyLog(): Log {
  const topics = encodeEventTopics({ abi: MONITOR_ABI, eventName: 'EmergencyScheduled' });
  return { address: FACTORY, topics, data: encodeAbiParameters([{ type: 'uint256' }], [9n]), blockNumber: 3n, transactionHash: pad('0x03'), logIndex: 0 } as unknown as Log;
}

const cfg = { governance: [FACTORY], largeWithdrawal: { [ETH]: 10n ** 19n } };

describe('monitor', () => {
  it('alerts on withdrawals at or above the threshold only', () => {
    expect(evaluate([withdrawnLog(10n ** 19n - 1n)], cfg)).toEqual([]);
    const a = evaluate([withdrawnLog(10n ** 19n)], cfg);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ kind: 'LargeWithdrawal', severity: 'warning' });
    expect(a[0]!.detail.amount).toBe('10000000000000000000');
  });

  it('alerts on every governance event, emergencies as critical', () => {
    const a = evaluate([proposedLog(), emergencyLog()], cfg);
    expect(a.map((x) => [x.kind, x.severity])).toEqual([
      ['ParamsProposed', 'warning'],
      ['EmergencyScheduled', 'critical'],
    ]);
    expect(a[0]!.detail.feeBps).toBe('50');
  });

  it('ignores tokens without a configured threshold and undecodable logs', () => {
    expect(evaluate([withdrawnLog(10n ** 30n)], { governance: [], largeWithdrawal: {} })).toEqual([]);
    expect(evaluate([{ ...withdrawnLog(1n), topics: [pad('0xdead')] } as Log], cfg)).toEqual([]);
  });
});
