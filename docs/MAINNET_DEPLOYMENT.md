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

## Source verification
All four contracts are **verified on Sourcify** (creation and runtime bytecode match), chain 4663:
[TimelockController](https://repo.sourcify.dev/4663/0x705047692aD56B5b0bb6BB2aC6d675B23344E5D5),
[StoqVaultFactory](https://repo.sourcify.dev/4663/0x6F6A20Ce6262004705E4248531cBf9Cefa885600),
[EmergencyMigrationRegistry](https://repo.sourcify.dev/4663/0x5054c6343e1555DCdCad8A36f84970388ec8C2dA),
[StoqVault implementation](https://repo.sourcify.dev/4663/0x61f45903579bDbBe1bA9af7e6140a42aCeA751CB).
Blockscout reads Sourcify-verified sources. If the explorer still shows "unverified", use its
"Verify & publish" form with the files in `contracts/deployments/verification/` (Standard JSON input,
compiler v0.8.28+commit.7893614a, constructor args from `robinhood-mainnet.json`).

## Hosting (Vercel, one deployment)
- Website (static) + `/api/indexer` (stateless, CDN-cached) + `/api/relayer` + `/api/monitor` (Vercel Cron,
  every 5 minutes), built by `scripts/vercel-build.mjs` (Build Output API).
- Vercel environment variables:
  - `RELAYER_PRIVATE_KEY` (required for gasless withdrawals; a dedicated key, never the deployer's).
  - `ALERT_WEBHOOK` (Slack/Discord-compatible URL for monitoring alerts).
  - `CRON_SECRET` (recommended: Vercel sends it to the cron, so outsiders cannot trigger the monitor).
  - Optional: `MIN_FEES`, `LARGE_WITHDRAWAL`, `NEXT_PUBLIC_DEPOSIT_CAP_ETH`, `NEXT_PUBLIC_DEPOSIT_CAP_USDG`.
- USDG: `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` ([Paxos docs](https://docs.paxos.com/guides/stablecoin/usdg/mainnet)), checked on-chain.
- Beta deposit cap in the website: 1 ETH / 2,500 USDG per vault.

## Still open
- **External audit.**
- Relayer key and alert webhook in the Vercel environment (see above).
- Indexer on Vercel does not scan reverted transactions (SPEC §12 burned leaves). This only matters
  for recovering a vault on a new device after a failed transaction.

## Relayer smoke test (2026-12-16)
- Relayer `0x4fac40E06F4F2480a5DAd0675c39bE0F9288C5BF`, funded with 0.002 ETH, running as the Vercel function `/api/relayer`.
- Test vault `0x9E159Fb88933B112CD9659c312C2E4e49f09dF17`: deposited 0.0001 ETH, withdrew 0.00008 ETH + 0.00002 ETH relayer fee through `https://stoq-alpha.vercel.app/api/relayer/relay/withdraw`.
  Tx `0x81e9121cdfab1c7009d66299adc69f41004ce9b3f3cb70c5c8cd3e9a18df432b`, 228,345 gas, sent by the relayer. Vault balance after: 0.
- Replaying the same signature through the relayer was rejected (400) without spending gas.
- A first attempt with amount = full balance was rejected by the relayer's simulation (`InsufficientBalance`): the vault pays `amount + relayerFee`. The withdraw form now checks this before signing.

## Alert webhook
- Set `ALERT_WEBHOOK` (type Sensitive) in the Vercel project to a Discord or Slack incoming-webhook URL, then redeploy.
  Messages carry both `content` (Discord) and `text` (Slack).
- Test it: `GET /api/monitor?test=1` with `Authorization: Bearer $CRON_SECRET` sends one "TestAlert" message.
  Test mode is refused when `CRON_SECRET` is not set, so the public cannot spam the webhook.

## Tokenized stocks in stats and monitoring (2026-12-17)
- `/api/indexer/stats` adds `stocks: { usd, tracked, holdings[] }`: every verified Robinhood stock token held by any vault
  (Multicall3 `balanceOf`), valued at Robinhood's price. `null` when the price source is unreachable; set `STOCKS=off` to disable.
- `/api/monitor` (every 5 min) also alerts on:
  - `LargeWithdrawal` of a stock worth at least `STOCK_LARGE_USD` (default 5000), with symbol and USD value;
  - `StockTransfersPaused` (critical): Robinhood paused every stock token via its registry;
  - `VaultBlockedByStockIssuer` (critical): Robinhood blocked a Stoq vault;
  - `StockBurnedFromVault` (critical): stock tokens burned out of a vault (only the issuer's `adminBurn` can do this);
  - `StockPaused` (warning): a single stock token paused.
- `/stocks/` lists every available stock token with price; the list follows Robinhood's API automatically.
