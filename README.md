# Stoq ($STOQ)

A post-quantum vault for ETH, USDG and other ERC-20 tokens on Robinhood Chain (an Arbitrum Orbit L2).

Every user gets their own vault: an EIP-1167 clone deployed through a CREATE2 factory, so its
address is known before it exists. Anyone can deposit. **Every withdrawal and every security-relevant
action needs a WOTS+ hash-based signature that the vault verifies on-chain.** The wallet that sends
the transaction (your normal wallet, or a relayer) has no authority at all.

> **The honest claim:** assets in your vault stay safe even if your regular wallet key is compromised.
>
> **What we do NOT claim:** Robinhood Chain itself, its bridge, its sequencer and the token contracts
> deployed on it (USDG and others) still use ECDSA keys and admin roles. Stoq does not make them
> quantum-safe. A token issuer that can freeze or pause its token can still do that inside a vault.

Supported assets: **ETH, USDG and Robinhood stock tokens** on Robinhood Chain (216 at launch) (official list via `api.robinhood.com/rhj`, every address verified on-chain; see `docs/STAGE8_STOCK_TOKENS_RESEARCH.md`). The stock issuer can pause, block and burn its tokens, also inside a vault.

Status: **live on Robinhood Chain mainnet (chain 4663), NOT externally audited.** Addresses and checks: `docs/MAINNET_DEPLOYMENT.md`. Use small amounts only.

## Repository layout

| Path | What |
|------|------|
| `SPEC.md` | Byte-level crypto spec (WOTS+ w=16, keccak256, XMSS-style tree h=10, message format). **Frozen.** |
| `packages/wots` | TypeScript library: keygen, sign, verify, Merkle, messages, BIP39 seed, AES-GCM seed encryption, Web Worker protocol. |
| `packages/abi` | ABIs exported from the Foundry build (`node contracts/scripts-export-abi.mjs`). |
| `packages/devchain` | Starts anvil and deploys the full stack for tests (`pnpm --filter @stoq/devchain start`). |
| `contracts` | Foundry: `WotsVerifier`, `StoqVault`, `StoqVaultFactory`, `EmergencyMigrationRegistry`, `StoqToken`, `StoqStaking`, `FeeSplitter`, deploy scripts. |
| `web` | Next.js static site (wagmi, viem, Tailwind). Keys are generated and used only inside a Web Worker. |
| `relayer` | Gasless withdrawals: simulate, then submit. Relayer address and fee are part of the signed message. |
| `indexer` | Event + calldata indexer (SQLite), public stats API, monitoring/alerts (`monitor`). |
| `docs` | Gas report, coverage, stage 8 research. |

## Quick start

```bash
pnpm install
pnpm test                                    # all TS packages (wots, relayer, indexer)
cd contracts && forge test                   # Solidity: unit, fuzz, invariant
pnpm --filter @stoq/web e2e                  # full browser flow against a local anvil
```

Requirements: Node ≥ 22 (uses `node:sqlite`), pnpm 10, Foundry (solc 0.8.28, EVM cancun), anvil for the
integration tests. The OpenZeppelin and forge-std libraries are git submodules
(`git submodule update --init --recursive`).

Local development of the website:

```bash
pnpm --filter @stoq/devchain start           # anvil on :8545 + deployed contracts, prints addresses
cp web/.env.example web/.env.local           # NEXT_PUBLIC_NETWORK=local + the printed addresses
pnpm --filter @stoq/web dev
```

## How it works (short)

1. The user writes down a separate 24-word phrase. From it, the browser derives a key set of 1,024
   one-time WOTS+ keys per `(chainId, vaultIndex, setIndex)` and computes the Merkle root.
2. The factory deploys a vault clone that stores only `(root, pubSeed)`.
3. To withdraw, the browser signs
   `keccak256(abi.encode(DOMAIN_TAG, chainId, vault, nonce, payload))` with an unused leaf. The vault
   verifies the signature and the Merkle path, marks the leaf used in a bitmap, and bumps the nonce.
4. When keys run low (the UI warns below 50), the user rotates to the next key set with a signature
   from the current one.
5. Optional per-vault timelock: withdrawals at or above a threshold must be queued, wait `delay`, and
   can be cancelled with a signature.

Gas: verification is about 80k gas, a withdrawal about 175k L2 gas plus about 2.7 KB of calldata (`docs/GAS_REPORT.md`).

## Trust assumptions (please read)

### Vaults
No owner, no upgrade, no pause. **No one, including the team, can move funds out of a vault.** The
factory owner can only change the protocol fee (hard cap 0.5%, 7-day delay, applied to withdrawals)
and the fee-discount source. If the factory misbehaves, the vault falls back to "no fee".

### Emergency migration registry: multisig trust, honestly
The registry is for tokens that are **not yet** in a vault. Users commit to a PQ key and approve
tokens to the registry today. If ECDSA is ever considered broken, the owner (a Safe multisig behind a
timelock) can schedule the emergency. After a 2-day delay anyone can activate it. From then on, the
holder of the committed PQ key can move the approved tokens into **their own** Stoq vault.

What you are trusting the multisig with:
- **Liveness.** If the signers never declare the emergency, the registry does nothing. Your tokens are
  still in your wallet, as before.
- **Timing.** If the signers declare the emergency without a real reason, commits close and approved
  tokens become movable, but **only by you**, **only to your own vault**, and only with your WOTS+
  signature. The multisig cannot redirect or take your tokens.
- **The race is real.** An attacker who can forge ECDSA signatures for your wallet can also spend or
  revoke your approval directly. The registry helps only if you migrate first. It is a best-effort
  escape hatch, not a guarantee.
- Multisig signers themselves use ECDSA keys. In a world where ECDSA is broken, they can be
  impersonated too. That is why the delay exists and why the worst they can do is close commits.

### Relayer
A relayer can refuse or delay your transaction, nothing more. The fee and the relayer address are
signed by you. Without a relayer you can always submit from any wallet that has gas.

### Website
The site is static. Seed and keys never leave the browser's Web Worker. The site uses a strict CSP
and no third-party scripts or analytics. If you are unsure, you can build it yourself from this
repository.

## Testing overview

- `packages/wots`: 63 vitest tests (determinism, round trips, tamper cases), plus fixtures that are
  re-checked by an independent Python implementation (`packages/wots/scripts/check_fixture.py`).
- `contracts`: unit, fuzz (1,000 runs; 10,000 with `FOUNDRY_PROFILE=ci`), invariants. Cross TS↔Solidity
  vectors, a full Solidity keygen that matches the TS root, attack cases, reentrancy and hostile
  tokens/recipients/factories. Coverage: `docs/COVERAGE.md`.
- `relayer`, `indexer`: integration tests against anvil.
- `web`: Playwright E2E (create → deploy → deposit → withdraw → rotate → withdraw).

## Security

See `SECURITY.md` (bug bounty) and `AUDIT_PREP.md` (scope, invariants, known issues).
