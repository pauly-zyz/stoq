# Launch checklist (mainnet)

**Mainnet deployment requires: a completed external audit AND explicit written permission from the
project owner.** Nothing in this repository deploys automatically.

## A. Before testnet (stage 5), needs owner permission

- [ ] Owner approves the testnet deploy.
- [ ] Network data re-checked against the official docs ([Connecting to Robinhood Chain](https://docs.robinhood.com/chain/connecting)):
      chain ID 46630, RPC `https://rpc.testnet.chain.robinhood.com`, explorer `https://explorer.testnet.chain.robinhood.com`.
- [ ] Deployer key funded with testnet ETH. Relayer key is **different** from the deployer key.
- [ ] USDG address from the owner, or `MockUSDG` (testnet only).
- [ ] `forge script script/DeployTestnet.s.sol --rpc-url $RPC_URL` simulation OK, then broadcast with `--verify`.
- [ ] Verified on the explorer (public source code).
- [ ] **EIP-1153 check:** one `withdraw` succeeds on testnet (proves TSTORE/TLOAD support for `ReentrancyGuardTransient`).
- [ ] Measure real user cost (L2 gas + L1 data fee for ~2.7 KB calldata) and update `docs/GAS_REPORT.md`.
- [ ] Vercel env: `NEXT_PUBLIC_NETWORK=robinhood-testnet`, `NEXT_PUBLIC_FACTORY_ADDRESS`, `NEXT_PUBLIC_USDG_ADDRESS`, `NEXT_PUBLIC_REGISTRY_ADDRESS`, optional `NEXT_PUBLIC_RELAYER_URL`, `NEXT_PUBLIC_INDEXER_URL`.
- [ ] Playwright E2E (`pnpm --filter @stoq/web e2e`) green against local devchain; manual run of the same flow on testnet.

## B. Audit gate

- [ ] External audit of `contracts/src/**` and `packages/wots/**` completed; all critical/high fixed and re-reviewed.
- [ ] Commit hash of the audited code recorded here: `________`.
- [ ] `SPEC.md` unchanged since the audit (any byte change → new audit of the verifier).
- [ ] Bug bounty live (`SECURITY.md`), amounts and cap set.

## C. Governance

- [ ] Safe multisig created on Robinhood Chain (recommend ≥ 3-of-5, signers on separate hardware wallets, at least 2 outside the core team).
- [ ] `TIMELOCK_DELAY` ≥ 2 days (factory params have an additional hard-coded 7-day delay).
- [ ] `DeployMainnet.s.sol` dry run on a fork: factory and registry owned by the TimelockController, deployer has **no** role (asserted in `test/DeployScripts.t.sol`).
- [ ] Initial `FEE_BPS` ≤ 50 (hard cap in code) and fee recipient = FeeSplitter or the Safe.
- [ ] Registry emergency procedure written down: who proposes, what evidence counts as "ECDSA broken".

## D. Limits (cap losses if there is a bug)

Vaults have no admin, so the protocol cannot force a cap on-chain. Caps are enforced in the official
UI and by communication, and lifted step by step:

| Phase | Duration | Max per vault (UI) | Target total TVL | Condition to move on |
|-------|----------|--------------------|------------------|----------------------|
| Guarded beta | ≥ 4 weeks | 1 ETH / 2,500 USDG | ≤ $250k | no incidents, monitoring quiet |
| Phase 2 | ≥ 8 weeks | 10 ETH / 25,000 USDG | ≤ $2.5M | second review or audit of any change |
| Open | — | none | — | — |

- [ ] UI enforces the per-vault deposit cap of the current phase (`NEXT_PUBLIC_DEPOSIT_CAP_*`, to be added in the release PR).
- [ ] Tokenized stocks **disabled** until the stage 8 decision (`docs/STAGE8_STOCK_TOKENS_RESEARCH.md`).

## E. Monitoring and operations

- [ ] Indexer running (`pnpm --filter @stoq/indexer start`), with `SCAN_CALLDATA=1`.
- [ ] Monitor running (`pnpm --filter @stoq/indexer monitor`) with `ALERT_WEBHOOK`, `GOVERNANCE_ADDRESSES` (timelock, registry), and `LARGE_WITHDRAWAL` thresholds.
- [ ] Alert test: a test withdrawal above the threshold and a `ParamsProposed` on testnet both reach the webhook.
- [ ] Relayer running with its own funded key, rate limits set, `MIN_FEE_*` configured.
- [ ] On-call rota and an incident playbook (who can pause the **website** and relayer; contracts cannot be paused by design).

## F. Website

- [ ] Production build has the CSP meta tag on every page (checked by `scripts/csp.mjs`) and the Vercel security headers (`vercel.json`).
- [ ] No analytics or third-party scripts anywhere (`grep -r "googletagmanager\|analytics" web/out` is empty).
- [ ] Wording review: only the honest claim ("Assets in your vault stay safe even if your regular wallet key is compromised."). No claim that Robinhood Chain or third-party tokens are quantum-safe.
- [ ] Domain with HSTS. The `TESTNET` badge removed only on mainnet.

## G. Go / no-go

- [ ] All of the above checked, signed off by: ________ (owner), date ________.
