import { describe, expect, it } from 'vitest';
import { blockWindow } from '../src/monitor-window.js';

// fake chain: block n has timestamp 1000 + floor(n * 0.25)  (4 blocks per second, like Arbitrum)
function fakeClient(head: bigint) {
  return {
    getBlockNumber: async () => head,
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: 1000n + blockNumber / 4n }),
  };
}

describe('monitor block window', () => {
  it('consecutive aligned windows cover every block exactly once', async () => {
    const c = fakeClient(10_000n) as never;
    const seen = new Set<bigint>();
    for (let start = 1000n; start < 3500n; start += 300n) {
      const w = await blockWindow(c, start, start + 300n, 0n);
      expect(w).not.toBeNull();
      for (let b = w!.from; b <= w!.to; b++) {
        expect(seen.has(b)).toBe(false);
        seen.add(b);
      }
    }
    expect(seen.size).toBe(10_001); // blocks 0..10000 (ts 1000..3500), the last window extends past head
  });

  it('a window in the future or before the floor is empty or clipped', async () => {
    const c = fakeClient(100n) as never;
    expect(await blockWindow(c, 5000n, 5300n, 0n)).toBeNull();
    const w = await blockWindow(c, 1000n, 1300n, 40n);
    expect(w).toEqual({ from: 40n, to: 100n });
  });
});
