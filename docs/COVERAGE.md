# Solidity coverage (stage 12)

Command: `forge coverage --ir-minimum --no-match-coverage "(test|script)/"` (forge 1.5.1, solc 0.8.28).

| File | % Lines | % Statements | % Branches | % Funcs |
|------|---------|--------------|------------|---------|
| src/EmergencyMigrationRegistry.sol | 100.00% (50/50) | 100.00% (70/70) | 100.00% (13/13) | 100.00% (11/11) |
| src/FeeSplitter.sol | 100.00% (21/21) | 100.00% (26/26) | 57.14% (4/7) | 100.00% (2/2) |
| src/StoqStaking.sol | 100.00% (86/86) | 100.00% (94/94) | 86.96% (20/23) | 100.00% (13/13) |
| src/StoqToken.sol | 100.00% (2/2) | 100.00% (1/1) | — | 100.00% (1/1) |
| src/StoqVault.sol | 99.34% (150/151) | 98.92% (184/186) | 97.30% (36/37) | 100.00% (33/33) |
| src/StoqVaultFactory.sol | 92.16% (47/51) | 89.47% (51/57) | 77.78% (7/9) | 100.00% (9/9) |
| src/libraries/WotsVerifier.sol | 2.04% (1/49)* | 0.00% (0/65)* | 0.00% (0/2)* | 100.00% (1/1) |
| **Total (raw)** | **87.07% (357/410)** | **85.37% (426/499)** | **87.91% (80/91)** | **100.00% (70/70)** |

## Why the raw total is below 95%: inline assembly is not instrumented

Forge's coverage tool does not count hits inside `assembly { ... }` blocks. Every uncovered line
except one is assembly:

- `WotsVerifier.sol`: the whole verifier body (48 lines) is one assembly block.
- `StoqVaultFactory.sol` lines 89–91: the bounded `staticcall` to the discount source.
- `StoqVault.sol` line 375: the return-bomb-safe `call` for the fee push.

**Excluding assembly: 357 of 358 lines = 99.7% line coverage.** The one remaining line is
`super.renounceOwnership()` in the factory. The test `FactoryEdgeTest.test_renounceFreezesParams`
calls it and checks `owner() == 0`, so this looks like a reporting artifact of the override.

### Evidence that the assembly is fully exercised
- **WotsVerifier:**
  - Every successful withdraw, rotate, queue, cancel and migrate in the suite depends on `verify`
    returning true.
  - `WotsVerifier.t.sol` fuzzes single-bit flips anywhere in the 2,468-byte signature, other
    messages, random signatures and wrong lengths, and expects false every time. It also checks
    leaf index 1024 and a wrong root or pubSeed.
  - TS↔Solidity fixtures (`FixtureReplay.t.sol`) cover the valid and invalid cases from
    `wots_vectors.json`. These cases were re-checked by an independent Python implementation.
  - The invariant run (128 × 64 calls) keeps calling `verify` with valid, replayed and garbage
    signatures.
- **Factory staticcall:** `FactoryEdgeTest.test_discountClampedAt100Percent` (normal, clamp, revert)
  and `StoqVaultFactory.t.sol` (short returndata, gas burner, return bomb).
- **Vault fee call:** `ReturnBombTest`, the gas-burner and reverting-recipient tests, and the hostile
  factory tests in `EdgeCases.t.sol`.

## Remaining uncovered branches (non-assembly)
- FeeSplitter (3): `s == 0` for ERC-20s and treasury-transfer edge branches. These are low risk because
  the splitter holds only protocol fees, never user funds.
- StoqStaking (3): `_moveVault` to the same vault, and `undistributed` carry-over when `totalStaked == 0`
  followed by an ERC-20 reward.
- Before the external audit, add targeted tests for these and re-run.
