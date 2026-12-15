import { describe, expect, it } from 'vitest';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { _keccakSmall, chainInPlace, F, leafHash, node, prfInto, tweak } from '../src/hash.js';
import { concat, toHex } from '../src/bytes.js';

describe('keccak fast path', () => {
  it('matches noble keccak_256 for every single-block length 0..135', () => {
    for (let len = 0; len < 136; len++) {
      const x = randomBytes(len);
      expect(toHex(_keccakSmall(x))).toBe(toHex(keccak_256(x)));
    }
  });
  it('known vector: keccak256("") ', () => {
    expect(toHex(_keccakSmall(new Uint8Array(0)))).toBe('0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  });
});

describe('tweak layout (SPEC §3)', () => {
  it('is 16 zero bytes then type,a,b,c as u32 big-endian', () => {
    expect(toHex(tweak(2, 0x01020304, 0x05060708, 0x090a0b0c))).toBe(
      '0x' + '00'.repeat(16) + '00000002' + '01020304' + '05060708' + '090a0b0c',
    );
  });
  it('equals (type<<96)|(a<<64)|(b<<32)|c as uint256', () => {
    const v = (3n << 96n) | (1023n << 64n) | (66n << 32n) | 14n;
    expect(BigInt(toHex(tweak(3, 1023, 66, 14)))).toBe(v);
  });
});

describe('tweakable hashes (SPEC §4)', () => {
  const seed = randomBytes(32);
  const x = randomBytes(32);
  it('F = H(pubSeed ‖ T(0,i,j,k) ‖ x)', () => {
    expect(toHex(F(seed, 5, 7, 9, x))).toBe(toHex(keccak_256(concat(seed, tweak(0, 5, 7, 9), x))));
  });
  it('chainInPlace == repeated F with step = position moved from', () => {
    const buf = new Uint8Array(64);
    buf.set(x, 32);
    chainInPlace(seed, 3, 4, 2, 5, buf, 32);
    let y: Uint8Array = x;
    for (let k = 2; k < 7; k++) y = F(seed, 3, 4, k, y);
    expect(toHex(buf.subarray(32))).toBe(toHex(y));
    expect(toHex(buf.subarray(0, 32))).toBe('0x' + '00'.repeat(32));
  });
  it('chain rejects running past position 15', () => {
    expect(() => chainInPlace(seed, 0, 0, 10, 6, new Uint8Array(32))).toThrow();
  });
  it('NODE = H(pubSeed ‖ T(2,l,k,0) ‖ L ‖ R)', () => {
    const l = randomBytes(32), r = randomBytes(32);
    expect(toHex(node(seed, 4, 9, l, r))).toBe(toHex(keccak_256(concat(seed, tweak(2, 4, 9, 0), l, r))));
  });
  it('LEAF = H(pubSeed ‖ T(1,i,0,0) ‖ pk)', () => {
    const pk = randomBytes(67 * 32);
    expect(toHex(leafHash(seed, 77, pk))).toBe(toHex(keccak_256(concat(seed, tweak(1, 77, 0, 0), pk))));
  });
  it('PRF = H(skSeed ‖ pubSeed ‖ T(3,i,j,0))', () => {
    const sk = randomBytes(32);
    const out = new Uint8Array(32);
    prfInto(sk, seed, 12, 34, out, 0);
    expect(toHex(out)).toBe(toHex(keccak_256(concat(sk, seed, tweak(3, 12, 34, 0)))));
  });
});
