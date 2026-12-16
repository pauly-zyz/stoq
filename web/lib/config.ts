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
  stocksUrl: process.env.NEXT_PUBLIC_STOCKS_URL || '',
};

export const deployed = config.factory !== null;

/**
 * Guarded-beta deposit caps per vault (LAUNCH_CHECKLIST §D), enforced by this website only:
 * the contracts accept any transfer. Override with NEXT_PUBLIC_DEPOSIT_CAP_ETH / _USDG (decimal
 * units, "0" = no cap). Only applied on mainnet presets.
 */
function cap(v: string | undefined, fallback: string): string | null {
  const x = (v ?? fallback).trim();
  return x === '0' || x === '' ? null : x;
}
export const depositCaps = config.preset.testnet
  ? { ETH: null, USDG: null }
  : { ETH: cap(process.env.NEXT_PUBLIC_DEPOSIT_CAP_ETH, '1'), USDG: cap(process.env.NEXT_PUBLIC_DEPOSIT_CAP_USDG, '2500') };
/** Beta cap for each stock position, in USD at the current Robinhood price. */
export const stockCapUsd: number | null = config.preset.testnet ? null : Number(cap(process.env.NEXT_PUBLIC_DEPOSIT_CAP_STOCK_USD, '2500') ?? 0) || null;
export const ZERO: Address = '0x0000000000000000000000000000000000000000';
