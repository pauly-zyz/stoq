import { describe, expect, it } from 'vitest';
import { countAvailableLeaves, isLowOnKeys, nextAvailableLeaf } from '../src/index.js';

describe('leaf selection (SPEC §12)', () => {
  it('skips on-chain used and locally burned leaves', () => {
    const used = new Set([0, 1, 3]);
    expect(nextAvailableLeaf((i) => used.has(i), new Set([2]))).toBe(4);
    expect(countAvailableLeaves((i) => used.has(i), new Set([2]))).toBe(1020);
  });
  it('returns null when exhausted; warns below 50', () => {
    expect(nextAvailableLeaf(() => true, new Set())).toBeNull();
    expect(isLowOnKeys(49)).toBe(true);
    expect(isLowOnKeys(50)).toBe(false);
  });
});
