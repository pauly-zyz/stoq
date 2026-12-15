/** WOTS+ one-time signatures, SPEC.md §5–§6. */
import { LEN, LEN1, N, NUM_LEAVES, W } from './params.js';
import { chainInPlace, leafHash, prfInto } from './hash.js';

/** Message digest -> 67 base-16 digits (64 message + 3 checksum), SPEC §5. */
export function messageDigits(m: Uint8Array): number[] {
  if (m.length !== 32) throw new Error('message must be 32 bytes');
  const d = new Array<number>(LEN);
  let csum = 0;
  for (let k = 0; k < 32; k++) {
    d[2 * k] = m[k]! >> 4;
    d[2 * k + 1] = m[k]! & 0x0f;
  }
  for (let i = 0; i < LEN1; i++) csum += W - 1 - d[i]!;
  d[64] = (csum >> 8) & 0x0f;
  d[65] = (csum >> 4) & 0x0f;
  d[66] = csum & 0x0f;
  return d;
}

export function assertLeafIndex(i: number): void {
  if (!Number.isInteger(i) || i < 0 || i >= NUM_LEAVES) throw new Error(`leafIndex out of range: ${i}`);
}

/** 67 secret elements of leaf i, concatenated (2144 bytes). SECRET. */
export function wotsSecretKey(skSeed: Uint8Array, pubSeed: Uint8Array, leaf: number): Uint8Array {
  assertLeafIndex(leaf);
  const sk = new Uint8Array(LEN * N);
  for (let j = 0; j < LEN; j++) prfInto(skSeed, pubSeed, leaf, j, sk, j * N);
  return sk;
}

/** Public chain ends of leaf i (2144 bytes). */
export function wotsPublicKey(skSeed: Uint8Array, pubSeed: Uint8Array, leaf: number): Uint8Array {
  const x = wotsSecretKey(skSeed, pubSeed, leaf);
  for (let j = 0; j < LEN; j++) chainInPlace(pubSeed, leaf, j, 0, W - 1, x, j * N);
  return x;
}

/** Leaf value of key i. */
export function wotsLeaf(skSeed: Uint8Array, pubSeed: Uint8Array, leaf: number): Uint8Array {
  const pk = wotsPublicKey(skSeed, pubSeed, leaf);
  return leafHash(pubSeed, leaf, pk);
}

/** σ (2144 bytes) for message m with key i. */
export function wotsSign(skSeed: Uint8Array, pubSeed: Uint8Array, leaf: number, m: Uint8Array): Uint8Array {
  const d = messageDigits(m);
  const x = wotsSecretKey(skSeed, pubSeed, leaf);
  for (let j = 0; j < LEN; j++) chainInPlace(pubSeed, leaf, j, 0, d[j]!, x, j * N);
  return x;
}

/** Recompute public chain ends from σ (2144 bytes). */
export function wotsPkFromSig(pubSeed: Uint8Array, leaf: number, m: Uint8Array, sigma: Uint8Array): Uint8Array {
  assertLeafIndex(leaf);
  if (sigma.length !== LEN * N) throw new Error('sigma must be 2144 bytes');
  const d = messageDigits(m);
  const x = Uint8Array.from(sigma);
  for (let j = 0; j < LEN; j++) chainInPlace(pubSeed, leaf, j, d[j]!, W - 1 - d[j]!, x, j * N);
  return x;
}

/** Leaf value recomputed from σ. */
export function wotsLeafFromSig(pubSeed: Uint8Array, leaf: number, m: Uint8Array, sigma: Uint8Array): Uint8Array {
  return leafHash(pubSeed, leaf, wotsPkFromSig(pubSeed, leaf, m, sigma));
}
