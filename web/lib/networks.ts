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
  note: 'Testnet. Test funds only.',
  testnet: true,
};

/**
 * Robinhood Chain mainnet. chain ID 4663 confirmed directly with eth_chainId on the RPC (2026-12-15);
 * RPC and explorer from Robinhood's docs as cited by the sources below.
 */
export const robinhoodMainnet: NetworkPreset = {
  key: 'robinhood-mainnet',
  chain: defineChain({
    id: 4663,
    name: 'Robinhood Chain',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: ['https://rpc.mainnet.chain.robinhood.com'] } },
    blockExplorers: { default: { name: 'Robinhood Chain Explorer (Blockscout)', url: 'https://robinhoodchain.blockscout.com' } },
    // Multicall3 bytecode confirmed on chain 4663 (eth_getCode) before use.
    contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
  }),
  sources: [
    { label: 'Robinhood Chain docs — Connecting', url: 'https://docs.robinhood.com/chain/connecting' },
    { label: 'Bitquery — chain ID 4663, RPC, explorer', url: 'https://docs.bitquery.io/docs/blockchain/robinhood/robinhood-chain-rpc-chain-id/' },
    { label: 'Goldsky — Robinhood Chain RPC', url: 'https://goldsky.com/blog/robinhood-chain-rpc-endpoint' },
  ],
  note: 'Mainnet. Chain ID 4663 was confirmed directly on the RPC (eth_chainId). Stoq contracts are NOT externally audited yet: use small amounts only.',
  testnet: false,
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

export const PRESETS: Record<string, NetworkPreset> = { [robinhoodMainnet.key]: robinhoodMainnet, [robinhoodTestnet.key]: robinhoodTestnet, [localAnvil.key]: localAnvil };
