import { expect, it } from 'vitest';
import { RateLimiter } from '../src/ratelimit.js';

it('fixed window', () => {
  let t = 0;
  const rl = new RateLimiter(2, 1000, () => t);
  expect([rl.take('a'), rl.take('a'), rl.take('a'), rl.take('b')]).toEqual([true, true, false, true]);
  t = 1000;
  expect(rl.take('a')).toBe(true);
});
