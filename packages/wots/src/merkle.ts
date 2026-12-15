/** XMSS-style Merkle tree of height 10, SPEC.md §7. */
import { N, NUM_LEAVES, TREE_HEIGHT } from './params.js';
import { node } from './hash.js';
import { equalBytes } from './bytes.js';
import { assertLeafIndex } from './wots.js';

/** levels[0] = leaves, levels[10] = [root]. */
export type MerkleTree = Uint8Array[][];

export function buildTree(pubSeed: Uint8Array, leaves: Uint8Array[]): MerkleTree {
  if (leaves.length !== NUM_LEAVES) throw new Error(`need ${NUM_LEAVES} leaves`);
  for (const l of leaves) if (l.length !== N) throw new Error('leaf must be 32 bytes');
  const levels: MerkleTree = [leaves.map((l) => Uint8Array.from(l))];
  for (let lvl = 1; lvl <= TREE_HEIGHT; lvl++) {
    const prev = levels[lvl - 1]!;
    const cur: Uint8Array[] = new Array(prev.length / 2);
    for (let k = 0; k < cur.length; k++) cur[k] = node(pubSeed, lvl, k, prev[2 * k]!, prev[2 * k + 1]!);
    levels.push(cur);
  }
  return levels;
}

export function treeRoot(tree: MerkleTree): Uint8Array {
  return tree[TREE_HEIGHT]![0]!;
}

/** auth[l] = node[l][(i >> l) ^ 1], l = 0..9 */
export function authPath(tree: MerkleTree, leafIndex: number): Uint8Array[] {
  assertLeafIndex(leafIndex);
  const path: Uint8Array[] = [];
  for (let l = 0; l < TREE_HEIGHT; l++) path.push(Uint8Array.from(tree[l]![(leafIndex >> l) ^ 1]!));
  return path;
}

export function rootFromPath(pubSeed: Uint8Array, leafIndex: number, leaf: Uint8Array, path: Uint8Array[]): Uint8Array {
  assertLeafIndex(leafIndex);
  if (path.length !== TREE_HEIGHT) throw new Error('auth path must have 10 nodes');
  let x = leaf;
  for (let l = 1; l <= TREE_HEIGHT; l++) {
    const s = path[l - 1]!;
    if (s.length !== N) throw new Error('auth node must be 32 bytes');
    const idx = leafIndex >> l;
    x = ((leafIndex >> (l - 1)) & 1) === 0 ? node(pubSeed, l, idx, x, s) : node(pubSeed, l, idx, s, x);
  }
  return x;
}

export function verifyMerkleProof(root: Uint8Array, pubSeed: Uint8Array, leafIndex: number, leaf: Uint8Array, path: Uint8Array[]): boolean {
  try {
    return equalBytes(rootFromPath(pubSeed, leafIndex, leaf, path), root);
  } catch {
    return false;
  }
}
