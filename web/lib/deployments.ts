import type { Address } from 'viem';

/** Deployed contract addresses per network preset. Env vars (NEXT_PUBLIC_*_ADDRESS) override these. */
export const DEPLOYMENTS: Record<string, { factory: Address; registry: Address; usdg: Address | null; safe: Address; timelock: Address }> = {
  // Robinhood Chain mainnet, deployed 2026-12-15 (contracts/deployments/robinhood-mainnet.json).
  'robinhood-mainnet': {
    factory: '0x6F6A20Ce6262004705E4248531cBf9Cefa885600',
    registry: '0x5054c6343e1555DCdCad8A36f84970388ec8C2dA',
    // Paxos docs: https://docs.paxos.com/guides/stablecoin/usdg/mainnet — checked on-chain (USDG, 6 decimals)
    usdg: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
    safe: '0x802D84b19F68D32E2aeFa2C74465B0818dD40c9f',
    timelock: '0x705047692aD56B5b0bb6BB2aC6d675B23344E5D5',
  },
};
