/** Leaf selection, SPEC.md §12. */
import { LOW_KEYS_THRESHOLD, NUM_LEAVES } from './params.js';

export type LeafPredicate = (leafIndex: number) => boolean;

/** Lowest leaf that is neither used on-chain nor burned locally; null if exhausted. */
export function nextAvailableLeaf(usedOnChain: LeafPredicate, burned: ReadonlySet<number>): number | null {
  for (let i = 0; i < NUM_LEAVES; i++) if (!usedOnChain(i) && !burned.has(i)) return i;
  return null;
}

export function countAvailableLeaves(usedOnChain: LeafPredicate, burned: ReadonlySet<number>): number {
  let n = 0;
  for (let i = 0; i < NUM_LEAVES; i++) if (!usedOnChain(i) && !burned.has(i)) n++;
  return n;
}

export function isLowOnKeys(available: number): boolean {
  return available < LOW_KEYS_THRESHOLD;
}
