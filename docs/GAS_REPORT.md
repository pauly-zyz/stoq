# Gas & calldata report (stage 3)

Measured with `forge test --gas-report` (solc 0.8.28, optimizer 10 000 runs, EVM cancun).
Numbers are L2 execution gas. On Robinhood Chain (Arbitrum Orbit) the user also pays
an L1/parent-chain data fee that is proportional to (compressed) calldata size.

## Signature verification

| case (fixture) | WOTS chain steps | `WotsVerifier.verify` gas |
|---|---|---|
| withdraw_leaf511 | 480 | 77 119 |
| withdraw_eth_leaf0 | 495 | 78 829 |
| rotate_leaf1023 | 510 | 80 729 |
| withdraw_erc20_relayer_leaf1 | 555 | 86 039 |

≈ 119 gas per chain step + ≈ 20k fixed (leaf hash over 2 208 bytes, 10 Merkle nodes,
67 chain set-ups). The number of steps depends on the message (expected ≈ 510).

## Vault operations (execution gas, from the gas report)

| function | typical | max seen | notes |
|---|---|---|---|
| `withdraw` (ETH / ERC-20) | ~173–182k | 249k | first withdraw of a key set pays 2 fresh SSTOREs (nonce, bitmap word) |
| `rotateRoot` | ~137k | 162k | |
| `setDelay` | ~154k | 156k | |
| `queueWithdraw` | ~175k | 177k | |
| `executeWithdraw` | ~59k | | no signature check (verified at queue time) |
| `cancel` | ~109k | | |
| `createVault` (factory) | ~159k | | EIP-1167 clone + init |

## Calldata

| item | bytes |
|---|---|
| packed WOTS+ signature | 2 468 |
| full `withdraw(...)` calldata | 2 756 |
| full `rotateRoot(...)` calldata | ~2 600 |

Calldata is mostly high-entropy hashes, so it compresses poorly; budget ≈ 2.7 KB of
L1 data per signed action. User cost ≈ `L2 gas × L2 gas price + L1 data fee(2.7 KB)`.
The concrete fee must be measured on testnet (stage 5), where real gas prices exist.

## Security tooling results

- Fuzz: 1 000 runs per fuzz test (10 000 with `FOUNDRY_PROFILE=ci`).
- Invariant: 128 runs × 64 depth (8 192 calls): balance == deposits − signed withdrawals,
  no leaf reuse, no replay, nonce == successful signed actions.
- Slither (102 detectors): 1 real finding fixed (return-bomb on the fee push → now a
  raw `call` that never copies returndata). Remaining 11 informational results are
  intentional and documented in AUDIT_PREP.md: strict equality against the 0 sentinel,
  timestamp comparisons for deadlines/timelocks, inline assembly (verifier, bounded
  staticcall), zero fee-recipient meaning "fee disabled".
