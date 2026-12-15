/**
 * Builds the cross-implementation fixture consumed by the Solidity tests
 * (contracts/test/fixtures/wots_vectors.json) and by scripts/check_fixture.py.
 *
 * The mnemonic below is the PUBLIC BIP39 all-zero-entropy test vector.
 * It is for tests only and must never hold funds.
 */
import {
  DOMAIN, LEN, N, NUM_LEAVES, SIG_BYTES, TREE_HEIGHT, W, LEN1, LEN2,
  buildMessage, createSigner, decodeSignature, deriveKeySetSeeds, encodeMessagePreimage, encodeSignature,
  F, leafHash, masterSeedFromMnemonicSync, messageDigits, mnemonicFromEntropy, node, rotatePayload, sign,
  toHex, tweak, verify, withdrawPayload, wotsPkFromSig, ZERO_ADDRESS, type Address, type Signature,
} from '../src/index.js';

export const TEST_MNEMONIC = mnemonicFromEntropy(new Uint8Array(32));
export const TEST_CHAIN_ID = 31337n;
export const TEST_VAULT: Address = '0x5615dEB798BB3E4dFa0139dFa1b3D433Cc23b72f';
export const OTHER_VAULT: Address = '0x2e234DAe75C793f67A35089C9d99245E1C58470b';

const h = toHex;

function sigJson(s: Signature) {
  return {
    leafIndex: s.leafIndex,
    sigma: Array.from({ length: LEN }, (_, j) => h(s.sigma.slice(j * N, (j + 1) * N))),
    authPath: s.authPath.map(h),
    packed: h(encodeSignature(s)),
  };
}

export function buildFixture() {
  const masterSeed = masterSeedFromMnemonicSync(TEST_MNEMONIC);
  const ctx = { chainId: TEST_CHAIN_ID, vaultIndex: 0, setIndex: 0 };
  const seeds = deriveKeySetSeeds(masterSeed, ctx);
  const signer = createSigner(seeds);
  const pk = { root: signer.root, pubSeed: signer.pubSeed };
  const next = createSigner(deriveKeySetSeeds(masterSeed, { ...ctx, setIndex: 1 }));

  // --- primitive vectors ---
  const x0 = new Uint8Array(32).fill(0xab);
  const primitives = {
    tweak: [
      { type: 0, a: 7, b: 66, c: 14, value: h(tweak(0, 7, 66, 14)) },
      { type: 2, a: 10, b: 0, c: 0, value: h(tweak(2, 10, 0, 0)) },
      { type: 0, a: 0xffffffff, b: 0x01020304, c: 0xa0b0c0d0, value: h(tweak(0, 0xffffffff, 0x01020304, 0xa0b0c0d0)) },
    ],
    F: [
      { pubSeed: h(signer.pubSeed), leafIndex: 0, chainIndex: 0, step: 0, input: h(x0), output: h(F(signer.pubSeed, 0, 0, 0, x0)) },
      { pubSeed: h(signer.pubSeed), leafIndex: 1023, chainIndex: 66, step: 14, input: h(x0), output: h(F(signer.pubSeed, 1023, 66, 14, x0)) },
    ],
    node: [
      { pubSeed: h(signer.pubSeed), level: 1, index: 0, left: h(signer.tree[0]![0]!), right: h(signer.tree[0]![1]!), output: h(node(signer.pubSeed, 1, 0, signer.tree[0]![0]!, signer.tree[0]![1]!)) },
      { pubSeed: h(signer.pubSeed), level: 10, index: 0, left: h(signer.tree[9]![0]!), right: h(signer.tree[9]![1]!), output: h(signer.root) },
    ],
    digits: [
      new Uint8Array(32),
      new Uint8Array(32).fill(0xff),
      Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) & 0xff),
    ].map((m) => ({ message: h(m), digits: messageDigits(m) })),
  };

  // --- signature cases ---
  type Case = {
    name: string; action: string; chainId: string; vault: string; nonce: string;
    params: Record<string, string>; domainTag: string; payload: string; preimage: string; message: string;
    leaf: string; signature: ReturnType<typeof sigJson>;
  };
  const cases: Case[] = [];
  const now = 1_800_000_000n;

  function addCase(name: string, action: 'WITHDRAW' | 'ROTATE', nonce: bigint, leafIndex: number, params: Record<string, string>, payload: Uint8Array) {
    const fields = { domainTag: DOMAIN[action], chainId: TEST_CHAIN_ID, vault: TEST_VAULT, nonce, payload };
    const message = buildMessage(fields);
    const s = sign(signer, leafIndex, message);
    if (!verify(pk, message, s)) throw new Error('self-check failed');
    cases.push({
      name, action, chainId: TEST_CHAIN_ID.toString(), vault: TEST_VAULT, nonce: nonce.toString(), params,
      domainTag: h(DOMAIN[action]), payload: h(payload), preimage: h(encodeMessagePreimage(fields)), message: h(message),
      leaf: h(signer.tree[0]![leafIndex]!), signature: sigJson(s),
    });
  }

  const wEth = { token: ZERO_ADDRESS, to: '0x000000000000000000000000000000000000dEaD' as Address, amount: 10n ** 18n, relayer: ZERO_ADDRESS, relayerFee: 0n, deadline: now };
  addCase('withdraw_eth_leaf0', 'WITHDRAW', 0n, 0, stringify(wEth), withdrawPayload(wEth));
  const wTok = { token: '0x1111111111111111111111111111111111111111' as Address, to: '0x2222222222222222222222222222222222222222' as Address, amount: 123_456_789n, relayer: '0x3333333333333333333333333333333333333333' as Address, relayerFee: 1_000n, deadline: now + 3600n };
  addCase('withdraw_erc20_relayer_leaf1', 'WITHDRAW', 1n, 1, stringify(wTok), withdrawPayload(wTok));
  addCase('withdraw_leaf511', 'WITHDRAW', 2n, 511, stringify({ ...wTok, amount: 1n }), withdrawPayload({ ...wTok, amount: 1n }));
  const rot = { newRoot: next.root, newPubSeed: next.pubSeed };
  addCase('rotate_leaf1023', 'ROTATE', 3n, 1023, { newRoot: h(next.root), newPubSeed: h(next.pubSeed) }, rotatePayload(rot));

  // --- invalid cases (all must be rejected by any verifier) ---
  const base = cases[0]!;
  const baseSig = decodeSignature(base.signature.packed);
  const otherMsg = (vault: Address, chainId: bigint, tag: Uint8Array, nonce: bigint) =>
    h(buildMessage({ domainTag: tag, chainId, vault, nonce, payload: base.payload as `0x${string}` }));
  const flip = (b: Uint8Array, i: number) => { const c = Uint8Array.from(b); c[i] = c[i]! ^ 1; return c; };
  const invalid = [
    { name: 'other_vault', message: otherMsg(OTHER_VAULT, TEST_CHAIN_ID, DOMAIN.WITHDRAW, 0n), packed: base.signature.packed },
    { name: 'other_chain', message: otherMsg(TEST_VAULT, 1n, DOMAIN.WITHDRAW, 0n), packed: base.signature.packed },
    { name: 'other_action', message: otherMsg(TEST_VAULT, TEST_CHAIN_ID, DOMAIN.ROTATE, 0n), packed: base.signature.packed },
    { name: 'other_nonce', message: otherMsg(TEST_VAULT, TEST_CHAIN_ID, DOMAIN.WITHDRAW, 1n), packed: base.signature.packed },
    { name: 'sigma_bitflip', message: base.message, packed: h(encodeSignature({ ...baseSig, sigma: flip(baseSig.sigma, 100) })) },
    { name: 'auth_bitflip', message: base.message, packed: h(encodeSignature({ ...baseSig, authPath: baseSig.authPath.map((p, l) => (l === 4 ? flip(p, 0) : p)) })) },
    { name: 'wrong_leaf_index', message: base.message, packed: h(encodeSignature({ ...baseSig, leafIndex: 2 })) },
    { name: 'checksum_forgery_attempt', message: base.message, packed: h(encodeSignature({ ...baseSig, sigma: advanceAll(baseSig.sigma, base.message) })) },
  ].map((c) => ({ ...c, expectedValid: false }));
  for (const c of invalid) if (verify(pk, c.message as `0x${string}`, c.packed as `0x${string}`)) throw new Error(`invalid case verified: ${c.name}`);

  function advanceAll(sigma: Uint8Array, msg: string): Uint8Array {
    // Push every message chain one step forward (what an attacker can compute
    // without secrets); the checksum must make this fail.
    const d = messageDigits(Uint8Array.from(Buffer.from(msg.slice(2), 'hex')));
    const out = Uint8Array.from(sigma);
    for (let j = 0; j < LEN1; j++) if (d[j]! < 15) out.set(F(signer.pubSeed, 0, j, d[j]!, out.slice(j * N, (j + 1) * N)), j * N);
    return out;
  }

  // Leaf recomputation intermediate for case 0 (chain ends)
  const pkEnds = wotsPkFromSig(signer.pubSeed, 0, Buffer.from(base.message.slice(2), 'hex'), baseSig.sigma);
  if (h(leafHash(signer.pubSeed, 0, pkEnds)) !== base.leaf) throw new Error('leaf mismatch');

  return {
    spec: 'STOQ WOTS+ v1 (see SPEC.md)',
    warning: 'TEST ONLY. The mnemonic is the public BIP39 all-zero test vector. Never use it for funds.',
    params: { n: N, w: W, len1: LEN1, len2: LEN2, len: LEN, treeHeight: TREE_HEIGHT, numLeaves: NUM_LEAVES, sigBytes: SIG_BYTES },
    mnemonic: TEST_MNEMONIC,
    masterSeed: h(masterSeed),
    context: { chainId: TEST_CHAIN_ID.toString(), vaultIndex: 0, setIndex: 0 },
    skSeed: h(seeds.skSeed),
    pubSeed: h(signer.pubSeed),
    root: h(signer.root),
    nextKeySet: { setIndex: 1, root: h(next.root), pubSeed: h(next.pubSeed) },
    domainTags: { WITHDRAW: h(DOMAIN.WITHDRAW), ROTATE: h(DOMAIN.ROTATE) },
    leaf0ChainEnds: Array.from({ length: LEN }, (_, j) => h(pkEnds.slice(j * N, (j + 1) * N))),
    primitives,
    cases,
    invalid,
  };
}

function stringify(o: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : String(v)]));
}

export function fixtureJson(): string {
  return JSON.stringify(buildFixture(), null, 2) + '\n';
}
