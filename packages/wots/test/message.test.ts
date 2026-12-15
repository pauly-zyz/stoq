import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, keccak256 as viemKeccak, toHex as viemToHex, stringToBytes } from 'viem';
import {
  buildMessage, buildRotateMessage, buildWithdrawMessage, DOMAIN, domainTag, encodeMessagePreimage, rotatePayload, toHex, withdrawPayload, ZERO_ADDRESS,
  type Address,
} from '../src/index.js';
import { randomBytes } from '@noble/hashes/utils.js';

const vault: Address = '0x5615dEB798BB3E4dFa0139dFa1b3D433Cc23b72f';

describe('domain tags (SPEC §8.1)', () => {
  it('= keccak256("STOQ/v1/<NAME>")', () => {
    expect(toHex(DOMAIN.WITHDRAW)).toBe(viemKeccak(stringToBytes('STOQ/v1/WITHDRAW')));
    expect(toHex(DOMAIN.ROTATE)).toBe(viemKeccak(stringToBytes('STOQ/v1/ROTATE')));
    expect(toHex(DOMAIN.WITHDRAW)).not.toBe(toHex(DOMAIN.ROTATE));
  });
  it('rejects malformed names', () => {
    expect(() => domainTag('withdraw')).toThrow();
    expect(() => domainTag('')).toThrow();
  });
});

describe('buildMessage == keccak256(abi.encode(...)) (cross-checked with viem)', () => {
  it('random fields', () => {
    for (let t = 0; t < 50; t++) {
      const payload = randomBytes(32);
      const chainId = BigInt(viemToHex(randomBytes(8)));
      const nonce = BigInt(viemToHex(randomBytes(32)));
      const v = viemToHex(randomBytes(20)) as Address;
      const enc = encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'bytes32' }],
        [toHex(DOMAIN.WITHDRAW), chainId, v, nonce, toHex(payload)],
      );
      const f = { domainTag: DOMAIN.WITHDRAW, chainId, vault: v, nonce, payload };
      expect(toHex(encodeMessagePreimage(f))).toBe(enc);
      expect(toHex(buildMessage(f))).toBe(viemKeccak(enc));
    }
  });
  it('max uint256 nonce encodes; overflow rejected', () => {
    const f = { domainTag: DOMAIN.ROTATE, chainId: 1n, vault, nonce: (1n << 256n) - 1n, payload: new Uint8Array(32) };
    expect(() => buildMessage(f)).not.toThrow();
    expect(() => buildMessage({ ...f, nonce: 1n << 256n })).toThrow();
    expect(() => buildMessage({ ...f, nonce: -1n })).toThrow();
  });
  it('rejects bad address / payload length', () => {
    const f = { domainTag: DOMAIN.ROTATE, chainId: 1n, vault, nonce: 0n, payload: new Uint8Array(32) };
    expect(() => buildMessage({ ...f, vault: '0x1234' as Address })).toThrow();
    expect(() => buildMessage({ ...f, payload: new Uint8Array(31) })).toThrow();
  });
  it('every field changes the message (domain separation)', () => {
    const f = { domainTag: DOMAIN.WITHDRAW, chainId: 31337n, vault, nonce: 0n, payload: new Uint8Array(32) };
    const base = toHex(buildMessage(f));
    const variants = [
      { ...f, domainTag: DOMAIN.ROTATE },
      { ...f, chainId: 1n },
      { ...f, vault: '0x0000000000000000000000000000000000000001' as Address },
      { ...f, nonce: 1n },
      { ...f, payload: new Uint8Array(32).fill(1) },
    ];
    for (const v of variants) expect(toHex(buildMessage(v))).not.toBe(base);
  });
});

describe('payloads (SPEC §8.3)', () => {
  const w = { token: ZERO_ADDRESS, to: vault, amount: 10n ** 18n, relayer: '0x3333333333333333333333333333333333333333' as Address, relayerFee: 5n, deadline: 1_800_000_000n };
  it('WITHDRAW = keccak256(abi.encode(address,address,uint256,address,uint256,uint256))', () => {
    const enc = encodeAbiParameters(
      [{ type: 'address' }, { type: 'address' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'uint256' }],
      [w.token, w.to, w.amount, w.relayer, w.relayerFee, w.deadline],
    );
    expect(toHex(withdrawPayload(w))).toBe(viemKeccak(enc));
    const ctx = { chainId: 5n, vault, nonce: 9n };
    expect(toHex(buildWithdrawMessage(ctx, w))).toBe(toHex(buildMessage({ ...ctx, domainTag: DOMAIN.WITHDRAW, payload: withdrawPayload(w) })));
  });
  it('WITHDRAW rejects a fee without a relayer', () => {
    expect(() => withdrawPayload({ ...w, relayer: ZERO_ADDRESS })).toThrow();
    expect(() => withdrawPayload({ ...w, relayer: ZERO_ADDRESS, relayerFee: 0n })).not.toThrow();
  });
  it('ROTATE = keccak256(abi.encode(bytes32,bytes32))', () => {
    const r = randomBytes(32), p = randomBytes(32);
    const enc = encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [toHex(r), toHex(p)]);
    expect(toHex(rotatePayload({ newRoot: r, newPubSeed: p }))).toBe(viemKeccak(enc));
    const ctx = { chainId: 5n, vault, nonce: 1n };
    expect(toHex(buildRotateMessage(ctx, { newRoot: r, newPubSeed: p }))).toBe(toHex(buildMessage({ ...ctx, domainTag: DOMAIN.ROTATE, payload: rotatePayload({ newRoot: r, newPubSeed: p }) })));
  });
});
