# Audit preparation

This document is for external auditors. It lists scope, the trust model, invariants, known and
accepted issues, and the results of the internal review. Byte-level crypto is in `SPEC.md` (frozen,
v1 + Appendix A).

## 1. Scope

| File | nSLOC (approx.) | Notes |
|------|-----------------|-------|
| `contracts/src/libraries/WotsVerifier.sol` | ~120 | assembly WOTS+ (w=16, len=67) + XMSS Merkle (h=10) verifier. **Highest priority.** |
| `contracts/src/StoqVault.sol` | ~330 | per-user vault (EIP-1167 clone). No owner, no upgrade. |
| `contracts/src/StoqVaultFactory.sol` | ~140 | CREATE2 clones, fee params (cap 0.5%, 7-day delay). |
| `contracts/src/EmergencyMigrationRegistry.sol` | ~150 | pre-committed PQ keys; post-emergency migration of approved tokens. |
| `contracts/src/StoqToken.sol` | ~15 | fixed-supply ERC-20 + permit. |
| `contracts/src/StoqStaking.sol` | ~200 | stake/cooldown, fee-discount tiers, multi-token reward-per-token. |
| `contracts/src/FeeSplitter.sol` | ~40 | splits protocol fees between stakers and treasury. |
| `packages/wots/src/**` | TS | signer used by users. A TS/Solidity mismatch locks funds, so it is in scope. |

Compiler: solc 0.8.28, optimizer 10 000 runs, EVM `cancun`. OpenZeppelin v5.4.0.

## 2. Trust model

| Actor | Can | Cannot |
|-------|-----|--------|
| Vault user (holder of the 24-word PQ phrase) | everything on their vault, via WOTS+ signatures | — |
| `msg.sender` of any vault tx (EOA, relayer) | pay gas; front-run with the same signed data | change any signed parameter; authorize anything |
| Factory owner (Timelock ← Safe) | propose fee ≤ 0.5%, fee recipient, discount source; effective after 7 days | touch vault funds, change vault code, change roots |
| Registry owner (Timelock ← Safe) | schedule (2-day delay) / cancel the emergency | move tokens; migration needs the user's WOTS+ signature to the user's own vault |
| Relayer | submit, or refuse to submit | change fee, recipient or amount (all signed) |
| Token issuers (USDG, stock tokens) | pause, freeze, blacklist **at the token level** | — out of our control, documented to users |

## 3. Invariants (tested in `test/invariant/VaultInvariant.t.sol` and unit tests)

1. Vault balance == deposits − Σ(amounts of successful signed withdrawals).
2. Each leaf of each key set is accepted at most once (`_usedLeaves` bitmap keyed by `keySetIndex*4 + word`).
3. Nonce increases by exactly 1 per signed action. Messages bind (tag, chainId, vault, nonce, payload).
4. Fee ≤ `MAX_FEE_BPS` (50) regardless of what the factory returns. Any fee failure means fee = 0, never a revert.
5. With `delay > 0`: no instant withdrawal at or above threshold, no instant rotate, no instant delay decrease or threshold increase.
6. Registry: no `commit` after an emergency is scheduled; `migrate` only to `factory.isVault` addresses.

## 4. Internal review: known and accepted items

| # | Item | Status / rationale |
|---|------|--------------------|
| K1 | `ReentrancyGuardTransient` needs EIP-1153 (TSTORE/TLOAD). Robinhood Chain is an Arbitrum Orbit chain (ArbOS ≥ 20 supports Cancun opcodes). | **Must be verified on testnet** before deploy (LAUNCH_CHECKLIST). |
| K2 | Protocol-fee push is best effort: ETH via a raw call (50k gas, no returndata copy, so return-bomb safe), ERC-20 via `trySafeTransfer`. On failure `FeeSkipped` is emitted and the user gets the full amount. | Intentional: the fee recipient must never be able to block withdrawals. |
| K3 | Queued operations survive a rotation. A withdrawal queued with key set *k* can still execute after rotating to *k+1*. | Intentional: cancel works with any current key. Users who suspect compromise must **cancel**, not only rotate. The UI says this. |
| K4 | `executeWithdraw` does not re-check `deadline`; it is checked at queue time. | Accepted: the user can cancel during the delay. Documented in SPEC Appendix A. |
| K5 | Front-running a signed tx (same calldata) only changes who pays gas. | Accepted; `msg.sender` is not part of authorization by design. |
| K6 | Leaf "burned" when the signature leaves the worker, not when mined (SPEC §12). Reverted txs reveal signatures; the indexer scans calldata of reverted txs. | Wallet-side rule; tested in `indexer.test.ts`. |
| K7 | `transfer()`/`send()` (2300 gas) to a vault clone fails because `receive` emits an event via delegatecall. | Accepted; docs tell users to send ETH with a normal transfer (wallets forward all gas). |
| K8 | Staking rewards: a user can stake just before `notifyReward` and capture a share. The 7-day unstake cooldown limits this. | Accepted economic trade-off. |
| K9 | Registry: after `activateEmergency`, a migration race with an attacker holding the ECDSA key. The attacker can move the tokens with `transferFrom`/revoke the approval. | Inherent: the registry protects only if users migrate before the attacker acts. Explained in README. |
| K10 | Slither informational: strict equality with the 0 sentinel, `block.timestamp` comparisons, inline assembly, zero fee recipient meaning "disabled". | Reviewed, intentional. |
| K12 | Slither `arbitrary-send-erc20` on `EmergencyMigrationRegistry.migrate` (`safeTransferFrom(account, vault, amount)`). | Intentional: `account` must have committed `keccak(root, pubSeed)`, the call carries a WOTS+ signature from that key set over (account, token, amount, vault, deadline), and `vault` must be a factory vault. Covered by `EmergencyRegistry.t.sol`. |
| K11 | `MAX_DELAY = 30 days`; the `uint64` cast of `executeAfter` is safe for any realistic timestamp. | — |

## 5. Areas we want the auditors to focus on

1. `WotsVerifier` assembly: memory layout, calldata bounds (signature length must be exactly 2468), base-w and checksum digits, chain-step loop bounds, Merkle direction bits from `leafIndex`.
2. Equivalence with `SPEC.md` and `packages/wots` (fixtures in `contracts/test/fixtures/wots_vectors.json`, an independent Python check in `packages/wots/scripts/check_fixture.py`).
3. Clone initialization: the implementation is locked (root = 1), and `initialize` is factory-only.
4. Fee path robustness (malicious factory return data, gas griefing via the discount staticcall).
5. Registry commit/reveal: commitment binding, per-account leaf bitmap and nonce.

## 6. Tooling and how to reproduce

```bash
cd contracts
forge test                                   # unit, fuzz (1k runs), invariant (128x64)
FOUNDRY_PROFILE=ci forge test                # 10k fuzz runs
forge coverage --ir-minimum --no-match-coverage "(test|script)/"
slither . --filter-paths "lib|test|script"
pnpm --filter @stoq/wots test && python3 packages/wots/scripts/check_fixture.py
```

Coverage and gas numbers: see `docs/COVERAGE.md` and `docs/GAS_REPORT.md`.
