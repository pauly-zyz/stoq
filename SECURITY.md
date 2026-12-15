# Security policy

Stoq holds user funds. We take every report seriously.

## Scope

| In scope | Out of scope |
|----------|--------------|
| `contracts/src/**` (vault, factory, verifier, registry, token, staking, fee splitter) | Third-party contracts (USDG, stock tokens, Robinhood Chain system contracts) |
| `packages/wots/**` (key derivation, signing, encryption of the seed) | Attacks that need the user's 24-word Stoq phrase or their unlocked device |
| `web/**` (seed handling, CSP, signing flow) | Social engineering, phishing sites that are not ours |
| `relayer/**`, `indexer/**` (only where they can cause loss of funds or burnt keys) | Denial of service on public RPCs or the hosted website |
| `SPEC.md` (spec-level flaws, mismatches between TS and Solidity) | Findings already listed in `AUDIT_PREP.md` as known/accepted |

## Severity and rewards (draft: final amounts are set before mainnet)

| Severity | Example | Reward |
|----------|---------|--------|
| Critical | Funds leave a vault without a valid WOTS+ signature; a leaf can be reused; TS/Solidity mismatch that locks funds | up to 10% of funds at risk, capped (cap set at launch) |
| High | Fee cap or 7-day parameter delay can be bypassed; registry migration by a non-owner; seed leaves the browser | fixed amount (set at launch) |
| Medium | Griefing that burns a user's keys or blocks withdrawals for an extended time | fixed amount |
| Low | Issues with limited impact | discretionary |

## How to report

- Use **GitHub private vulnerability reporting** on this repository ("Security" tab → "Report a
  vulnerability"). Do not open public issues for vulnerabilities.
- Include: affected component and commit, impact, a proof of concept (a Foundry test is ideal), and
  your payout address.
- We acknowledge within 72 hours and give a first assessment within 7 days.

## Rules

- Test only on local forks or testnet. Never exploit mainnet funds beyond a minimal proof.
- No public disclosure until a fix is deployed, or 90 days have passed, whichever comes first.
- Whitehat rescue on mainnet only if funds are actively being drained. Return everything within 72
  hours; you will still be rewarded.

## Important: what the team cannot do

There is **no admin function that can move user funds**, and vaults are not upgradeable. A
vulnerability in a deployed vault therefore cannot be "patched" by the team. Mitigation means users
withdraw to a new vault, which is why we rely on audits, TVL caps (see `LAUNCH_CHECKLIST.md`) and
monitoring.
