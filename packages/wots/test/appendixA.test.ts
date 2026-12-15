import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, keccak256 as vk, stringToBytes } from 'viem';
import {
  cancelPayload, DOMAIN, migratePayload, protocolFee, queuePayload, registryCommitment, setDelayPayload, setThresholdPayload, toHex, withdrawPayload, ZERO_ADDRESS,
} from '../src/index.js';

const A = '0x1111111111111111111111111111111111111111' as const;
const B = '0x2222222222222222222222222222222222222222' as const;

describe('SPEC Appendix A payloads (cross-checked with viem abi.encode)', () => {
  it('domain tags', () => {
    for (const n of ['QUEUE', 'CANCEL', 'SET_DELAY', 'SET_THRESHOLD', 'MIGRATE'] as const) {
      expect(toHex(DOMAIN[n])).toBe(vk(stringToBytes(`STOQ/v1/${n}`)));
    }
  });
  it('SET_DELAY / SET_THRESHOLD / CANCEL', () => {
    expect(toHex(setDelayPayload(86400n))).toBe(vk(encodeAbiParameters([{ type: 'uint256' }], [86400n])));
    expect(() => setDelayPayload(31n * 86400n)).toThrow();
    expect(toHex(setThresholdPayload(A, 5n))).toBe(vk(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [A, 5n])));
    expect(toHex(cancelPayload(7n))).toBe(vk(encodeAbiParameters([{ type: 'uint256' }], [7n])));
  });
  it('QUEUE wraps (innerTag, innerPayload)', () => {
    const inner = withdrawPayload({ token: ZERO_ADDRESS, to: A, amount: 1n, relayer: ZERO_ADDRESS, relayerFee: 0n, deadline: 9n });
    expect(toHex(queuePayload('WITHDRAW', inner))).toBe(
      vk(encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [toHex(DOMAIN.WITHDRAW), toHex(inner)])),
    );
  });
  it('MIGRATE and registry commitment', () => {
    const p = { account: A, token: B, amount: 10n ** 18n, destinationVault: A, deadline: 123n };
    expect(toHex(migratePayload(p))).toBe(
      vk(encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }], [p.account, p.token, p.amount, p.destinationVault, p.deadline])),
    );
    const r = `0x${'ab'.repeat(32)}` as const, s = `0x${'cd'.repeat(32)}` as const;
    expect(toHex(registryCommitment(r, s))).toBe(vk(encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [r, s])));
  });
  it('protocol fee: floor, capped at 50 bps', () => {
    expect(protocolFee(1000_000000n, 50n)).toBe(5_000000n);
    expect(protocolFee(199n, 50n)).toBe(0n);
    expect(protocolFee(10000n, 500n)).toBe(50n);
  });
});
