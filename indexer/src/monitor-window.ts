import type { PublicClient } from 'viem';

/** First block with timestamp >= t (binary search; ~log2(head) RPC calls). */
export async function blockAtOrAfter(client: PublicClient, t: bigint, lo: bigint, hi: bigint): Promise<bigint> {
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    const b = await client.getBlock({ blockNumber: mid });
    if (b.timestamp < t) lo = mid + 1n;
    else hi = mid;
  }
  return lo;
}

/**
 * Block range [from, to] whose timestamps fall in [start, end). Consecutive cron runs with aligned
 * windows therefore cover every block exactly once. Returns null if no block is in the window.
 */
export async function blockWindow(client: PublicClient, start: bigint, end: bigint, floor: bigint): Promise<{ from: bigint; to: bigint } | null> {
  const head = await client.getBlockNumber();
  const headBlock = await client.getBlock({ blockNumber: head });
  const hi = headBlock.timestamp < end ? head + 1n : await blockAtOrAfter(client, end, floor, head + 1n);
  const from = await blockAtOrAfter(client, start, floor, hi);
  if (from >= hi) return null;
  return { from, to: hi - 1n };
}
