# Stage 8: tokenized stocks, research report (NO CODE YET)

Status: **decided 2026-12-16: option A (deferred).** The owner asked for the most effective and efficient path.
Stoq ships with ETH and USDG only; stock-token wording was removed from the website and README, and the
docs FAQ tells users not to deposit stock tokens. Revisit when Robinhood publishes on-chain transfer rules
and official token addresses.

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
