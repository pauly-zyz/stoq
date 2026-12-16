# Stage 8: tokenized stocks, research report (NO CODE YET)

Status: **IMPLEMENTED 2026-12-16 on the owner's instruction** ("activate tokenized stocks"). The earlier
option-A deferral is superseded by the on-chain verification below, which resolved the open questions.

Research date: 2026-12-15. All facts below come from public secondary sources (linked). I could not
read Robinhood's own token contracts or legal terms from this environment, so every point marked
**UNVERIFIED** must be confirmed on-chain or in Robinhood's terms before any code is written.

## Question

Can a Robinhood stock token be held by a third-party smart contract (a Stoq vault clone) and later
transferred out of it by that contract?

## Findings

| # | Finding | Confidence | Source |
|---|---------|------------|--------|
| 1 | Robinhood stock tokens launched for **EU customers only**. US users are excluded (geo-restricted). | High | [Robinhood newsroom](https://robinhood.com/us/en/newsroom/robinhood-launches-stock-tokens-reveals-layer-2-blockchain-and-expands-crypto-suite-in-eu-and-us-with-perpetual-futures-and-staking), [Cointelegraph](https://www.cointelegraph.com/news/robinhood-expands-tokenization-500-us-stocks-etfs-arbitrum) |
| 2 | In the initial phase customers **could not withdraw** stock tokens from the Robinhood app to self-custody. Robinhood said on-chain transfers would come later. | Medium (may have changed) | [Robinhood newsroom](https://robinhood.com/us/en/newsroom/robinhood-launches-stock-tokens-reveals-layer-2-blockchain-and-expands-crypto-suite-in-eu-and-us-with-perpetual-futures-and-staking), [The Defiant](https://thedefiant.io/robinhood-tokenized-stocks-face-criticism-from-openai-and-blockchain-researchers) |
| 3 | The token contracts were first deployed on Arbitrum One (≈213 contracts) and are meant to move to Robinhood Chain. | High | [The Block](https://www.theblock.co/news/business/2025-07-02-robinhood-pays-5-in-transaction-fees-to-deploy-213-tokenized-stock-contracts-on-arbitrum-360783) |
| 4 | Researchers reported a transfer-restriction / allowlist mechanism (KYC registry) in the token contracts. An Offchain Labs engineer disputed parts of that reading. | **UNVERIFIED / disputed** | [The Defiant](https://thedefiant.io/robinhood-tokenized-stocks-face-criticism-from-openai-and-blockchain-researchers) |
| 5 | The tokens are derivatives tracking the share price (not shares with shareholder rights) and are issued under EU regulation. Issuers of such instruments typically keep pause, freeze, forced-transfer and allowlist powers. | Medium | [Robinhood Chain support](https://robinhood.com/us/en/support/articles/robinhood-chain-mainnet/), [Cointelegraph](https://www.cointelegraph.com/news/robinhood-expands-tokenization-500-us-stocks-etfs-arbitrum) |

## What this means for Stoq

1. **If transfers are allowlisted** (finding 4), a newly created vault clone is not on the
   allowlist. Deposits into it revert, or worse, succeed and then withdrawals revert. Stoq cannot fix
   this from its side: only the issuer can allowlist addresses.
2. **If the issuer can freeze or force-transfer** (finding 5), stock tokens inside a Stoq vault are
   *not* protected by WOTS+ against the issuer. The honest claim would need a caveat: "protected
   against theft of your wallet key, not against actions of the token issuer."
3. **If tokens cannot leave the Robinhood app** (finding 2), there is nothing to put in a vault.
4. **The issuer contract itself uses ECDSA admin keys.** As CLAUDE.md requires, we must never claim
   these tokens are quantum-safe.

## Options for the owner to decide

- **A. Drop stock tokens for now.** Ship ETH and USDG only. Revisit when Robinhood publishes
  on-chain transfer rules. *(My recommendation, given the unverified allowlist.)*
- **B. Ask Robinhood to allowlist the factory pattern** (every predicted clone address). This needs
  a business relationship. It is unclear whether their compliance model allows per-user contracts.
- **C. Generic support only.** The vault already holds any ERC-20 ("Other token" in the UI). We
  could add a token list and prices, plus a pre-deposit check that simulates `transfer` to the vault
  and warns if it would fail. No Robinhood-specific promises.

## What I need from you

1. Choose A, B or C (or another direction).
2. If B or C: the official token contract addresses on Robinhood Chain. Per CLAUDE.md I will not
   guess addresses.
3. Permission to start coding stage 8.


## Update 2026-12-16: verified on-chain and implemented

The "UNVERIFIED" findings above are now settled by reading Robinhood's own verified source and testing on mainnet.

**Token contract.** Every Robinhood stock token on chain 4663 is an ERC-1967 beacon proxy whose beacon is
`0xe10b6f6B275de231345c20D14Ab812db62151b00` (it is also the access-control registry). Implementation
`0xb35490d6f9163DE4F80d88dc75c3516eb64C5aE2`, contract `Stock`, source verified on Sourcify. Transfer rules:

| Power | Function | Effect on a Stoq vault |
|---|---|---|
| Blocklist (no allowlist) | registry `isBlocked`, checked on sender, receiver and msg.sender | A vault can receive and send stocks unless the issuer blocks it or the recipient |
| Pause | token `pause()` and registry `pause()` | All transfers revert, including vault withdrawals |
| Admin burn | `adminBurn(from, amount)` | The issuer can burn tokens held by any address, including a vault |
| Corporate actions | `uiMultiplier()` | Balances stay in raw units; share-equivalent = balance × multiplier |

So finding 4 ("allowlist/KYC") is **false for transfers**: there is no allowlist. Finding 5 (issuer powers) is **true**.

**Mainnet evidence.**
- `eth_call` transfers from real TSLA/AAPL holders to Stoq vault `0xF1a0…507E` return `true`, and from the vault back out return `true`.
- Fork tests `StockTokensForkTest` (`MAINNET_FORK=1`) deposit real TSLA and AAPL into a new vault from the live factory and withdraw them with a WOTS+ signature.
- Mock tests `StockTokensTest` (10 tests, incl. fuzz) reproduce pause, registry pause, blocked vault, blocked recipient, blocked fee recipient (fee skipped, withdrawal succeeds), relayer fee in stock, admin burn and multiplier.

**Token list and prices.** Official Robinhood endpoints (docs.robinhood.com/chain/stock-token-apis):
`GET https://api.robinhood.com/rhj/assets` (216 active tokens on 4663 at launch) and `GET /rhj/prices`
(raw bid/ask, not multiplier-adjusted). `/api/stocks` serves the list only after checking each address's
beacon slot on-chain, so a spoofed API response cannot introduce a look-alike token. Displayed token
price = mid(bid, ask) × currentMultiplier, matching Robinhood's description of the Chainlink feed value.

**Website safeguards.** Deposits are simulated before the wallet signs. Before a stock withdrawal is signed, the
website checks the token's pause flag and the blocklist for the vault and the recipient, because a signature that
is never mined still burns a one-time key. Beta cap: $2,500 per stock position (website only).
