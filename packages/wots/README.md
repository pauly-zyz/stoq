# @stoq/wots

WOTS+ (w=16, keccak256) one-time signatures with an XMSS-style Merkle tree of
1024 keys. Byte-level reference: [`/SPEC.md`](../../SPEC.md).

Pure TypeScript (noble/scure), no Node APIs: runs in browsers and Web Workers.

```ts
import {
  generateMnemonic, masterSeedFromMnemonic, deriveKeySetSeeds, createSigner,
  buildWithdrawMessage, signPacked, verify,
} from '@stoq/wots';

const ms = await masterSeedFromMnemonic(mnemonic);              // SECRET
const signer = createSigner(deriveKeySetSeeds(ms, { chainId, vaultIndex: 0, setIndex: 0 }),
  { onProgress: (done, total) => {} });                         // ~1.5 s, run in a Worker
// public key for the vault: signer.root, signer.pubSeed

const msg = buildWithdrawMessage({ chainId, vault, nonce }, { token, to, amount, relayer, relayerFee, deadline });
const sig = signPacked(signer, leafIndex, msg);                 // 2468 bytes, leaf must be unused (SPEC §12)
verify({ root: signer.root, pubSeed: signer.pubSeed }, msg, sig);
```

In the web app use the worker (`@stoq/wots/worker`, protocol in
`src/worker-protocol.ts`) so the mnemonic and `skSeed` stay inside the worker.

## Scripts

| command | what |
|---|---|
| `pnpm test` | vitest suite |
| `pnpm fixtures` | regenerate `contracts/test/fixtures/wots_vectors.json` |
| `pnpm bench` | time a full 1024-key keygen |
| `python3 scripts/check_fixture.py` | independent Python re-implementation of SPEC.md checks the fixture (needs `pycryptodome`) |
