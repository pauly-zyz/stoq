/** STOQ WOTS+/XMSS parameters. See SPEC.md §2. Do not change. */
export const N = 32;
export const W = 16;
export const LOG_W = 4;
export const LEN1 = 64;
export const LEN2 = 3;
export const LEN = 67;
export const TREE_HEIGHT = 10;
export const NUM_LEAVES = 1 << TREE_HEIGHT; // 1024
export const SIG_BYTES = 4 + LEN * N + TREE_HEIGHT * N; // 2468

/** Tweak types, SPEC.md §3. */
export const TweakType = {
  CHAIN: 0,
  LEAF: 1,
  TREE: 2,
  SK_PRF: 3,
} as const;

/** Warn the user when fewer unburned leaves than this remain (SPEC §12). */
export const LOW_KEYS_THRESHOLD = 50;
