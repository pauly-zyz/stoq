/**
 * Keccak-256 and the tweakable hash functions of SPEC.md §3–§4.
 *
 * Hot path: F() is called ~1.1M times during key generation, so single-block
 * inputs (<= 135 bytes) are hashed with a hand-rolled sponge on top of
 * noble's audited keccak-f[1600] permutation, without allocations. Results are
 * checked against noble's keccak_256 in the tests.
 */
import { keccak_256, keccakP } from '@noble/hashes/sha3.js';
import { isLE } from '@noble/hashes/utils.js';
import { LEN, N, TweakType } from './params.js';
import { writeU32 } from './bytes.js';

const RATE = 136; // keccak-256 rate in bytes

export function keccak256(data: Uint8Array): Uint8Array {
  return keccak_256(data);
}

// Shared sponge state (module-local; JS is single-threaded per worker/realm).
const st32 = new Uint32Array(50);
const st8 = new Uint8Array(st32.buffer);

/** Finish a single-block hash whose `len` input bytes are already in st8. Output -> out[outOff..+32]. */
function permuteSmall(len: number, out: Uint8Array, outOff: number): void {
  st8[len] = st8[len]! ^ 0x01;
  st8[RATE - 1] = st8[RATE - 1]! ^ 0x80;
  keccakP(st32, 24);
  for (let i = 0; i < 32; i++) out[outOff + i] = st8[i]!;
}

function writeTweak(buf: Uint8Array, off: number, type: number, a: number, b: number, c: number): void {
  // bytes off..off+15 are already zero (state was cleared)
  writeU32(buf, off + 16, type);
  writeU32(buf, off + 20, a);
  writeU32(buf, off + 24, b);
  writeU32(buf, off + 28, c);
}

/** T(type,a,b,c) as 32 bytes (SPEC §3). */
export function tweak(type: number, a: number, b: number, c: number): Uint8Array {
  const t = new Uint8Array(32);
  writeTweak(t, 0, type, a, b, c);
  return t;
}

/** H(w0 ‖ w1 ‖ w2) for three 32-byte words -> out[outOff..outOff+32]. */
function hash96(w0: Uint8Array, w1: Uint8Array, w2: Uint8Array, out: Uint8Array, outOff: number): void {
  if (!isLE) {
    // Portable fallback (big-endian hosts only; browsers and Node on x86/ARM are LE).
    const buf = new Uint8Array(96);
    buf.set(w0, 0);
    buf.set(w1, 32);
    buf.set(w2, 64);
    out.set(keccak_256(buf), outOff);
    return;
  }
  st32.fill(0);
  st8.set(w0, 0);
  st8.set(w1, 32);
  st8.set(w2, 64);
  permuteSmall(96, out, outOff);
}

/** F(pubSeed, T(CHAIN,i,j,k), x) = H(pubSeed ‖ T ‖ x) */
export function F(pubSeed: Uint8Array, leaf: number, chainIdx: number, step: number, x: Uint8Array): Uint8Array {
  const out = new Uint8Array(N);
  hash96(pubSeed, tweak(TweakType.CHAIN, leaf, chainIdx, step), x, out, 0);
  return out;
}

/**
 * chain(x, start, steps; i, j) in place on x[xOff..xOff+32] (SPEC §6).
 */
export function chainInPlace(
  pubSeed: Uint8Array,
  leaf: number,
  chainIdx: number,
  start: number,
  steps: number,
  x: Uint8Array,
  xOff = 0,
): void {
  if (start + steps > 15) throw new Error('chain overflow');
  for (let k = start; k < start + steps; k++) {
    if (isLE) {
      st32.fill(0);
      st8.set(pubSeed, 0);
      writeTweak(st8, 32, TweakType.CHAIN, leaf, chainIdx, k);
      for (let i = 0; i < 32; i++) st8[64 + i] = x[xOff + i]!;
      permuteSmall(96, x, xOff);
    } else {
      const v = F(pubSeed, leaf, chainIdx, k, x.subarray(xOff, xOff + 32));
      x.set(v, xOff);
    }
  }
}

/** PRF(skSeed, pubSeed, i, j) = H(skSeed ‖ pubSeed ‖ T(SK_PRF,i,j,0)) -> out[outOff..] */
export function prfInto(skSeed: Uint8Array, pubSeed: Uint8Array, leaf: number, chainIdx: number, out: Uint8Array, outOff: number): void {
  hash96(skSeed, pubSeed, tweak(TweakType.SK_PRF, leaf, chainIdx, 0), out, outOff);
}

/** NODE(pubSeed, level, k, L, R) = H(pubSeed ‖ T(TREE,level,k,0) ‖ L ‖ R) */
export function node(pubSeed: Uint8Array, level: number, index: number, left: Uint8Array, right: Uint8Array): Uint8Array {
  const out = new Uint8Array(N);
  if (isLE) {
    st32.fill(0);
    st8.set(pubSeed, 0);
    writeTweak(st8, 32, TweakType.TREE, level, index, 0);
    st8.set(left, 64);
    st8.set(right, 96);
    permuteSmall(128, out, 0);
  } else {
    const buf = new Uint8Array(128);
    buf.set(pubSeed, 0);
    buf.set(tweak(TweakType.TREE, level, index, 0), 32);
    buf.set(left, 64);
    buf.set(right, 96);
    out.set(keccak_256(buf));
  }
  return out;
}

/** LEAF(pubSeed, i, pk) where pk is the 67*32 = 2144-byte concatenation of chain ends. */
export function leafHash(pubSeed: Uint8Array, leaf: number, pk: Uint8Array): Uint8Array {
  if (pk.length !== LEN * N) throw new Error('pk must be 2144 bytes');
  const buf = new Uint8Array(64 + LEN * N);
  buf.set(pubSeed, 0);
  writeTweak(buf, 32, TweakType.LEAF, leaf, 0, 0);
  buf.set(pk, 64);
  return keccak_256(buf);
}

/** Exposed for tests: the fast single-block sponge for arbitrary short input. */
export function _keccakSmall(input: Uint8Array): Uint8Array {
  if (input.length >= RATE) throw new Error('too long');
  const out = new Uint8Array(32);
  st32.fill(0);
  st8.set(input, 0);
  permuteSmall(input.length, out, 0);
  return out;
}
