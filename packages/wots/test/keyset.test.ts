import { describe, expect, it } from 'vitest';
import { randomBytes } from '@noble/hashes/utils.js';
import {
  authPath, computeLeaves, createSigner, decodeSignature, deriveKeySetSeeds, encodeSignature, masterSeedFromMnemonic,
  masterSeedFromMnemonicSync, NUM_LEAVES, rootFromPath, SIG_BYTES, sign, signPacked, toHex, verify, verifyMerkleProof,
} from '../src/index.js';
import { TEST_MNEMONIC, TEST_MNEMONIC_2, testSigner } from './helpers.js';

const ctx = { chainId: 31337n, vaultIndex: 0, setIndex: 0 };

describe('determinism (recovery from seed only)', () => {
  it('same mnemonic + context → same root, twice, independently', async () => {
    const a = testSigner();
    const b = createSigner(deriveKeySetSeeds(await masterSeedFromMnemonic(TEST_MNEMONIC), ctx));
    expect(toHex(b.root)).toBe(toHex(a.root));
    expect(toHex(b.pubSeed)).toBe(toHex(a.pubSeed));
  });
  it('pinned root for the public test mnemonic (detects any spec drift)', () => {
    expect(toHex(testSigner().root)).toBe('0x0076c587fb71a6d0ed40d45d0c814e2de94a21a22b8995c8624c4f63b329a918');
  });
  it('mnemonic is normalized (case/whitespace) before derivation', () => {
    const messy = '  ' + TEST_MNEMONIC.toUpperCase().split(' ').join('   ') + '\n';
    expect(toHex(masterSeedFromMnemonicSync(messy))).toBe(toHex(masterSeedFromMnemonicSync(TEST_MNEMONIC)));
  });
  it('different chain / vault / set / mnemonic → different seeds', () => {
    const ms = masterSeedFromMnemonicSync(TEST_MNEMONIC);
    const base = deriveKeySetSeeds(ms, ctx);
    const variants = [
      deriveKeySetSeeds(ms, { ...ctx, chainId: 1n }),
      deriveKeySetSeeds(ms, { ...ctx, vaultIndex: 1 }),
      deriveKeySetSeeds(ms, { ...ctx, setIndex: 1 }),
      deriveKeySetSeeds(masterSeedFromMnemonicSync(TEST_MNEMONIC_2), ctx),
    ];
    const all = [base, ...variants].flatMap((s) => [toHex(s.skSeed), toHex(s.pubSeed)]);
    expect(new Set(all).size).toBe(all.length);
  });
  it('cached (public) leaves reproduce the same root', () => {
    const s = testSigner();
    const again = createSigner(deriveKeySetSeeds(masterSeedFromMnemonicSync(TEST_MNEMONIC), ctx), { cachedLeaves: s.tree[0] });
    expect(toHex(again.root)).toBe(toHex(s.root));
  });
  it('reports keygen progress up to 1024/1024', () => {
    const seeds = { skSeed: randomBytes(32), pubSeed: randomBytes(32) };
    const seen: number[] = [];
    computeLeaves(seeds, (d, t) => { expect(t).toBe(NUM_LEAVES); seen.push(d); }, 256);
    expect(seen).toEqual([256, 512, 768, 1024]);
  });
});

describe('Merkle proofs', () => {
  it('every leaf proof verifies; wrong index / sibling fails', () => {
    const s = testSigner();
    for (let i = 0; i < NUM_LEAVES; i++) {
      const p = authPath(s.tree, i);
      expect(verifyMerkleProof(s.root, s.pubSeed, i, s.tree[0]![i]!, p)).toBe(true);
    }
    const p = authPath(s.tree, 5);
    expect(verifyMerkleProof(s.root, s.pubSeed, 4, s.tree[0]![5]!, p)).toBe(false);
    const bad = p.map((x, l) => (l === 9 ? randomBytes(32) : x));
    expect(verifyMerkleProof(s.root, s.pubSeed, 5, s.tree[0]![5]!, bad)).toBe(false);
    expect(verifyMerkleProof(s.root, s.pubSeed, 5, s.tree[0]![5]!, p.slice(0, 9))).toBe(false);
    expect(verifyMerkleProof(s.root, s.pubSeed, 1024, s.tree[0]![5]!, p)).toBe(false);
    expect(toHex(rootFromPath(s.pubSeed, 5, s.tree[0]![5]!, p))).toBe(toHex(s.root));
  });
});

describe('sign / verify', () => {
  const s = testSigner();
  const pk = { root: s.root, pubSeed: s.pubSeed };

  it('valid for first, middle and last leaf', () => {
    for (const i of [0, 1, 511, 512, 1022, 1023]) {
      const m = randomBytes(32);
      const sig = sign(s, i, m);
      expect(verify(pk, m, sig)).toBe(true);
      expect(verify(pk, m, encodeSignature(sig))).toBe(true);
      expect(verify({ root: toHex(s.root), pubSeed: toHex(s.pubSeed) }, toHex(m), toHex(encodeSignature(sig)))).toBe(true);
    }
  });

  it('rejects every tampering', () => {
    const m = randomBytes(32);
    const sig = sign(s, 42, m);
    const packed = encodeSignature(sig);
    const m2 = Uint8Array.from(m); m2[31] = m2[31]! ^ 1;
    expect(verify(pk, m2, sig)).toBe(false);
    expect(verify({ root: randomBytes(32), pubSeed: s.pubSeed }, m, sig)).toBe(false);
    expect(verify({ root: s.root, pubSeed: randomBytes(32) }, m, sig)).toBe(false);
    expect(verify(pk, m, { ...sig, leafIndex: 43 })).toBe(false);
    // flip one bit in each region of the packed signature
    for (const off of [3, 4, 4 + 66 * 32 + 31, 2148, SIG_BYTES - 1]) {
      const t = Uint8Array.from(packed); t[off] = t[off]! ^ 1;
      expect(verify(pk, m, t)).toBe(false);
    }
    expect(verify(pk, m, packed.slice(0, SIG_BYTES - 1))).toBe(false);
    expect(verify(pk, m, new Uint8Array([...packed, 0]))).toBe(false);
  });

  it('random bit flips never verify (fuzz)', () => {
    const m = randomBytes(32);
    const packed = signPacked(s, 7, m);
    for (let t = 0; t < 200; t++) {
      const c = Uint8Array.from(packed);
      const bit = Math.floor(Math.random() * SIG_BYTES * 8);
      c[bit >> 3] = c[bit >> 3]! ^ (1 << (bit & 7));
      expect(verify(pk, m, c)).toBe(false);
    }
  });

  it('packed encoding round-trips and has the SPEC §9 layout', () => {
    const m = randomBytes(32);
    const sig = sign(s, 0x2a7, m);
    const packed = encodeSignature(sig);
    expect(packed.length).toBe(2468);
    expect(Array.from(packed.slice(0, 4))).toEqual([0, 0, 0x02, 0xa7]);
    expect(toHex(packed.slice(4, 36))).toBe(toHex(sig.sigma.slice(0, 32)));
    expect(toHex(packed.slice(2148, 2180))).toBe(toHex(sig.authPath[0]!));
    const d = decodeSignature(packed);
    expect(d.leafIndex).toBe(0x2a7);
    expect(toHex(encodeSignature(d))).toBe(toHex(packed));
  });

  it('decode rejects leafIndex >= 1024 and bad lengths', () => {
    const packed = signPacked(s, 1, randomBytes(32));
    const t = Uint8Array.from(packed); t[2] = 0x04; // 1024+1
    expect(() => decodeSignature(t)).toThrow();
    expect(() => decodeSignature(packed.slice(1))).toThrow();
  });

  it('sign rejects bad inputs', () => {
    expect(() => sign(s, 1024, randomBytes(32))).toThrow();
    expect(() => sign(s, 0, randomBytes(31))).toThrow();
  });
});
