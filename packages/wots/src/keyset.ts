/**
 * Key-set level API: keygen (1024 one-time keys -> Merkle root), signing and
 * local verification.
 */
import { NUM_LEAVES, N } from './params.js';
import { wotsLeaf, wotsLeafFromSig, wotsSign, assertLeafIndex } from './wots.js';
import { authPath, buildTree, type MerkleTree, treeRoot, verifyMerkleProof } from './merkle.js';
import { type Signature, decodeSignature, encodeSignature } from './signature.js';
import { type BytesLike, toBytes } from './bytes.js';

/** Public key of a key set (SPEC §7): what the vault stores. */
export interface PublicKeySet {
  root: Uint8Array;
  pubSeed: Uint8Array;
}

/** Secret seeds of a key set (SPEC §10). skSeed is SECRET. */
export interface KeySetSeeds {
  skSeed: Uint8Array;
  pubSeed: Uint8Array;
}

/** Everything needed to sign. `leaves` are public and may be cached. */
export interface Signer extends KeySetSeeds {
  tree: MerkleTree;
  root: Uint8Array;
}

export type ProgressFn = (done: number, total: number) => void;

/** Compute all 1024 leaves (the expensive part: ~1.1M hashes). */
export function computeLeaves(seeds: KeySetSeeds, onProgress?: ProgressFn, progressEvery = 16): Uint8Array[] {
  const skSeed = toBytes(seeds.skSeed, N, 'skSeed');
  const pubSeed = toBytes(seeds.pubSeed, N, 'pubSeed');
  const leaves: Uint8Array[] = new Array(NUM_LEAVES);
  for (let i = 0; i < NUM_LEAVES; i++) {
    leaves[i] = wotsLeaf(skSeed, pubSeed, i);
    if (onProgress && ((i + 1) % progressEvery === 0 || i + 1 === NUM_LEAVES)) onProgress(i + 1, NUM_LEAVES);
  }
  skSeed.fill(0);
  return leaves;
}

/**
 * Full key generation. Pass `cachedLeaves` (public data, e.g. from IndexedDB)
 * to skip the expensive part; they are re-hashed into the tree and the root is
 * returned, so a wrong cache yields a root mismatch rather than bad signatures.
 */
export function createSigner(seeds: KeySetSeeds, opts: { cachedLeaves?: Uint8Array[]; onProgress?: ProgressFn } = {}): Signer {
  const skSeed = toBytes(seeds.skSeed, N, 'skSeed');
  const pubSeed = toBytes(seeds.pubSeed, N, 'pubSeed');
  const leaves = opts.cachedLeaves ?? computeLeaves({ skSeed, pubSeed }, opts.onProgress);
  const tree = buildTree(pubSeed, leaves);
  return { skSeed, pubSeed, tree, root: treeRoot(tree) };
}

export function publicKeyOf(signer: Signer): PublicKeySet {
  return { root: Uint8Array.from(signer.root), pubSeed: Uint8Array.from(signer.pubSeed) };
}

/**
 * Sign a 32-byte message with one-time key `leafIndex`.
 * The CALLER is responsible for never reusing a leaf (SPEC §12) — see LeafTracker.
 */
export function sign(signer: Signer, leafIndex: number, message: BytesLike): Signature {
  assertLeafIndex(leafIndex);
  const m = toBytes(message, 32, 'message');
  const sigma = wotsSign(signer.skSeed, signer.pubSeed, leafIndex, m);
  return { leafIndex, sigma, authPath: authPath(signer.tree, leafIndex) };
}

/** Sign and return the packed 2468-byte encoding. */
export function signPacked(signer: Signer, leafIndex: number, message: BytesLike): Uint8Array {
  return encodeSignature(sign(signer, leafIndex, message));
}

/** Local verification, mirrors the on-chain verifier. Never throws. */
export function verify(pk: { root: BytesLike; pubSeed: BytesLike }, message: BytesLike, sig: Signature | BytesLike): boolean {
  try {
    const root = toBytes(pk.root, N, 'root');
    const pubSeed = toBytes(pk.pubSeed, N, 'pubSeed');
    const m = toBytes(message, 32, 'message');
    const s = sig instanceof Uint8Array || typeof sig === 'string' ? decodeSignature(sig) : sig;
    const leaf = wotsLeafFromSig(pubSeed, s.leafIndex, m, s.sigma);
    return verifyMerkleProof(root, pubSeed, s.leafIndex, leaf, s.authPath);
  } catch {
    return false;
  }
}
