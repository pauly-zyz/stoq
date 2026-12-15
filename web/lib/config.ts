import { getAddress, isAddress, type Address } from 'viem';
import { PRESETS, robinhoodMainnet, type NetworkPreset } from './networks';
import { DEPLOYMENTS } from './deployments';

function addr(v: string | undefined): Address | null {
  return v && isAddress(v) ? getAddress(v) : null;
}

const preset: NetworkPreset = PRESETS[process.env.NEXT_PUBLIC_NETWORK ?? ''] ?? robinhoodMainnet;
const d = DEPLOYMENTS[preset.key];
const rpcOverride = process.env.NEXT_PUBLIC_RPC_URL || '';

export const config = {
  preset,
  chain: rpcOverride
    ? { ...preset.chain, rpcUrls: { default: { http: [rpcOverride] } } }
    : preset.chain,
  factory: addr(process.env.NEXT_PUBLIC_FACTORY_ADDRESS) ?? d?.factory ?? null,
  usdg: addr(process.env.NEXT_PUBLIC_USDG_ADDRESS) ?? d?.usdg ?? null,
  registry: addr(process.env.NEXT_PUBLIC_REGISTRY_ADDRESS) ?? d?.registry ?? null,
  safe: d?.safe ?? null,
  timelock: d?.timelock ?? null,
  relayerUrl: process.env.NEXT_PUBLIC_RELAYER_URL || '',
  indexerUrl: process.env.NEXT_PUBLIC_INDEXER_URL || '',
};

export const deployed = config.factory !== null;
export const ZERO: Address = '0x0000000000000000000000000000000000000000';
