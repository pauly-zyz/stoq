import { describe, expect, it } from 'vitest';
import { randomBytes } from '@noble/hashes/utils.js';
import { messageDigits, wotsLeaf, wotsLeafFromSig, wotsPublicKey, wotsPkFromSig, wotsSign } from '../src/wots.js';
import { fromHex, toHex } from '../src/bytes.js';
import { F } from '../src/hash.js';

describe('base-w digits + checksum (SPEC §5)', () => {
  it('all-zero message: csum 960 = 0x3C0', () => {
    const d = messageDigits(new Uint8Array(32));
    expect(d.slice(0, 64).every((x) => x === 0)).toBe(true);
    expect(d.slice(64)).toEqual([3, 12, 0]);
  });
  it('all-0xff message: csum 0', () => {
    const d = messageDigits(new Uint8Array(32).fill(0xff));
    expect(d.slice(0, 64).every((x) => x === 15)).toBe(true);
    expect(d.slice(64)).toEqual([0, 0, 0]);
  });
  it('high nibble first (big-endian)', () => {
    const m = new Uint8Array(32);
    m[0] = 0xa5;
    m[31] = 0x3c;
    const d = messageDigits(m);
    expect([d[0], d[1], d[62], d[63]]).toEqual([0xa, 0x5, 0x3, 0xc]);
  });
  it('matches RFC 8391 base_w(toByte(csum<<4,2),3) on random input', () => {
    for (let t = 0; t < 200; t++) {
      const m = randomBytes(32);
      const d = messageDigits(m);
      let csum = 0;
      for (let i = 0; i < 64; i++) csum += 15 - d[i]!;
      const v = csum << 4;
      const b = [(v >> 8) & 0xff, v & 0xff];
      expect(d.slice(64)).toEqual([b[0]! >> 4, b[0]! & 15, b[1]! >> 4]);
      expect(d).toHaveLength(67);
      expect(d.every((x) => x >= 0 && x < 16)).toBe(true);
    }
  });
  it('rejects non-32-byte messages', () => {
    expect(() => messageDigits(new Uint8Array(31))).toThrow();
  });
});

describe('WOTS+ one-time key', () => {
  const sk = randomBytes(32), ps = randomBytes(32);
  it('sign → pkFromSig recovers the public key', () => {
    const m = randomBytes(32);
    const sig = wotsSign(sk, ps, 3, m);
    expect(toHex(wotsPkFromSig(ps, 3, m, sig))).toBe(toHex(wotsPublicKey(sk, ps, 3)));
    expect(toHex(wotsLeafFromSig(ps, 3, m, sig))).toBe(toHex(wotsLeaf(sk, ps, 3)));
  });
  it('different message → different recovered leaf', () => {
    const m = randomBytes(32);
    const sig = wotsSign(sk, ps, 3, m);
    const m2 = Uint8Array.from(m);
    m2[0] = m2[0]! ^ 0x10;
    expect(toHex(wotsLeafFromSig(ps, 3, m2, sig))).not.toBe(toHex(wotsLeaf(sk, ps, 3)));
  });
  it('signature for leaf i does not verify as leaf j', () => {
    const m = randomBytes(32);
    const sig = wotsSign(sk, ps, 3, m);
    expect(toHex(wotsLeafFromSig(ps, 4, m, sig))).not.toBe(toHex(wotsLeaf(sk, ps, 4)));
  });
  it('checksum: advancing message chains (no secret needed) breaks verification', () => {
    const m = fromHex('0x' + '77'.repeat(32));
    const sig = wotsSign(sk, ps, 0, m);
    const m2 = fromHex('0x88' + '77'.repeat(31)); // digits 8,8 >= 7,7 in first byte
    const forged = Uint8Array.from(sig);
    for (let j = 0; j < 2; j++) {
      let x: Uint8Array = forged.slice(j * 32, (j + 1) * 32);
      for (let k = 7; k < 8; k++) x = F(ps, 0, j, k, x);
      forged.set(x, j * 32);
    }
    expect(toHex(wotsLeafFromSig(ps, 0, m2, forged))).not.toBe(toHex(wotsLeaf(sk, ps, 0)));
  });
  it('rejects out-of-range leaf index', () => {
    expect(() => wotsSign(sk, ps, 1024, randomBytes(32))).toThrow();
    expect(() => wotsSign(sk, ps, -1, randomBytes(32))).toThrow();
  });
});
