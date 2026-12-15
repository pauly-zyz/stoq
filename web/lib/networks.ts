import { defineChain, type Chain } from 'viem';

export interface NetworkPreset {
  key: string;
  chain: Chain;
  /** Where every value came from. Shown in the UI. */
  sources: { label: string; url: string }[];
  /** Human note on verification status. */
  note: string;
  testnet: boolean;
}

/**
 * Robinhood Chain Testnet. Values from the official docs page
 * https://docs.robinhood.com/chain/connecting (as summarized by search results on 2026-12-15;
 * that host was not reachable from the build environment) and cross-checked with
 * https://chainid.network/chain/46630/ . Re-verify on the official page before any deployment.
 */
export const robinhoodTestnet: NetworkPreset = {
  key: 'robinhood-testnet',
  chain: defineChain({
    id: 46630,
    name: 'Robinhood Chain Testnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: ['https://rpc.testnet.chain.robinhood.com'] } },
    blockExplorers: { default: { name: 'Robinhood Chain Testnet Explorer', url: 'https://explorer.testnet.chain.robinhood.com' } },
    testnet: true,
  }),
  sources: [
    { label: 'Robinhood Chain docs — Connecting', url: 'https://docs.robinhood.com/chain/connecting' },
    { label: 'chainid.network — 46630', url: 'https://chainid.network/chain/46630/' },
  ],
  note: 'Testnet only. Mainnet (chain ID 4663) is intentionally disabled until an external audit is complete.',
  testnet: true,
};

export const localAnvil: NetworkPreset = {
  key: 'local',
  chain: defineChain({
    id: 31337,
    name: 'Local devnet (anvil)',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
    testnet: true,
  }),
  sources: [{ label: 'Local anvil (pnpm --filter @stoq/devchain start)', url: 'https://getfoundry.sh/anvil/overview' }],
  note: 'Local development chain. Test funds only.',
  testnet: true,
};

export const PRESETS: Record<string, NetworkPreset> = { [robinhoodTestnet.key]: robinhoodTestnet, [localAnvil.key]: localAnvil };
