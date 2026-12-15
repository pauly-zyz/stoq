# Robinhood Chain mainnet deployment (2026-12-15)

Deployed on the owner's explicit instruction, **without an external audit** (recorded in CLAUDE.md).
Machine-readable record: `contracts/deployments/robinhood-mainnet.json`.

| Contract | Address |
|----------|---------|
| StoqVaultFactory | [0x6F6A20Ce6262004705E4248531cBf9Cefa885600](https://robinhoodchain.blockscout.com/address/0x6F6A20Ce6262004705E4248531cBf9Cefa885600) |
| StoqVault implementation | [0x61f45903579bDbBe1bA9af7e6140a42aCeA751CB](https://robinhoodchain.blockscout.com/address/0x61f45903579bDbBe1bA9af7e6140a42aCeA751CB) |
| EmergencyMigrationRegistry | [0x5054c6343e1555DCdCad8A36f84970388ec8C2dA](https://robinhoodchain.blockscout.com/address/0x5054c6343e1555DCdCad8A36f84970388ec8C2dA) |
| TimelockController (2 days) | [0x705047692aD56B5b0bb6BB2aC6d675B23344E5D5](https://robinhoodchain.blockscout.com/address/0x705047692aD56B5b0bb6BB2aC6d675B23344E5D5) |
| Safe 2-of-2 | [0x802D84b19F68D32E2aeFa2C74465B0818dD40c9f](https://robinhoodchain.blockscout.com/address/0x802D84b19F68D32E2aeFa2C74465B0818dD40c9f) |

Safe owners: `0xF4Ec212DfeC6f159EEC5b9b79c299C863e86Cdc3`, `0x4b08C1DbE28e4e260037299e8cb4B34c7FBe2195` (threshold 2).
Open it in the Safe app on Robinhood Chain to manage governance. **Both keys are required for any
governance action. Losing one of them freezes fee parameters and the emergency switch forever.**
User funds in vaults are never affected.

## Checks performed
- `eth_chainId` on `https://rpc.mainnet.chain.robinhood.com` → `0x1237` (4663).
- EIP-1153 (TSTORE/TLOAD) and MCOPY work (probed with `eth_call`).
- Bytecode on-chain equals the local compile (only immutable addresses differ).
- Ownership: factory and registry → Timelock; Timelock proposer/executor/canceller → Safe; no admin;
  deployer has no role.
- Real smoke test: vault `0xF1a0Bf48Fe7C3a9d739415E2117f8Ee42360507E` created (141,876 gas), deposit
  0.0001 ETH, withdrawal signed with WOTS+ verified on-chain (215,544 gas, ≈ 0.0000044 ETH at 0.02
  gwei), replay of the same signature rejected.
- Known loss: a first smoke-test run was interrupted after its deposit. The throwaway phrase was
  discarded, so **0.0001 ETH is permanently locked** in test vault
  `0x6DF960485c27A081EC408DA043D21ebB0FDb93b1`. These are not user funds.

## Source verification on Blockscout (manual, needed)
Blockscout's API is behind a Cloudflare browser challenge, so automated verification failed. To
verify each contract in a browser:

1. Open the contract address on https://robinhoodchain.blockscout.com → "Contract" → "Verify & publish".
2. Method: **Solidity (Standard JSON input)**. Compiler **v0.8.28+commit.7893614a**.
3. Upload the file from `contracts/deployments/verification/<Name>.standard-input.json`.
4. Contract name: `TimelockController`, `StoqVaultFactory`, `EmergencyMigrationRegistry` or `StoqVault`.
5. Constructor arguments: copy `constructorArgs` for that contract from
   `contracts/deployments/robinhood-mainnet.json` (without the `0x` prefix if the form asks).

Do the factory first: the vault implementation and every user vault (EIP-1167 clones) then link to
verified code.

## Not set yet
- **USDG:** the official USDG address on Robinhood Chain was not provided, so the website shows ETH
  and "Other token" only. Add it in `web/lib/deployments.ts` once confirmed.
- **Relayer and indexer** are not hosted yet (`NEXT_PUBLIC_RELAYER_URL`, `NEXT_PUBLIC_INDEXER_URL`).
- **Monitoring:** run `pnpm --filter @stoq/indexer monitor` with `FACTORY_ADDRESS`,
  `GOVERNANCE_ADDRESSES=0x705047692aD56B5b0bb6BB2aC6d675B23344E5D5,0x5054c6343e1555DCdCad8A36f84970388ec8C2dA`
  and an `ALERT_WEBHOOK`.
- **Deposit caps in the UI** (LAUNCH_CHECKLIST §D) are not implemented.
- **External audit** is still outstanding.
