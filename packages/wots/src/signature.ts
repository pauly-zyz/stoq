/** Packed signature encoding, SPEC.md §9. */
import { LEN, N, SIG_BYTES, TREE_HEIGHT } from './params.js';
import { assertLeafIndex } from './wots.js';
import { type BytesLike, toBytes, writeU32 } from './bytes.js';

export interface Signature {
  leafIndex: number;
  /** σ_0..σ_66 concatenated, 2144 bytes */
  sigma: Uint8Array;
  /** auth[0..9] */
  authPath: Uint8Array[];
}

export function encodeSignature(sig: Signature): Uint8Array {
  assertLeafIndex(sig.leafIndex);
  if (sig.sigma.length !== LEN * N) throw new Error('sigma must be 2144 bytes');
  if (sig.authPath.length !== TREE_HEIGHT) throw new Error('auth path must have 10 nodes');
  const out = new Uint8Array(SIG_BYTES);
  writeU32(out, 0, sig.leafIndex);
  out.set(sig.sigma, 4);
  sig.authPath.forEach((p, l) => {
    if (p.length !== N) throw new Error('auth node must be 32 bytes');
    out.set(p, 4 + LEN * N + l * N);
  });
  return out;
}

export function decodeSignature(data: BytesLike): Signature {
  const b = toBytes(data);
  if (b.length !== SIG_BYTES) throw new Error(`signature must be ${SIG_BYTES} bytes, got ${b.length}`);
  const leafIndex = ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
  assertLeafIndex(leafIndex);
  const sigma = b.slice(4, 4 + LEN * N);
  const authPath: Uint8Array[] = [];
  for (let l = 0; l < TREE_HEIGHT; l++) {
    const o = 4 + LEN * N + l * N;
    authPath.push(b.slice(o, o + N));
  }
  return { leafIndex, sigma, authPath };
}
