'use client';
import { useEffect, useState } from 'react';
import { erc20Abi, type Address } from 'viem';
import { config } from './config';
import { publicClient } from './wagmi';

/** One Robinhood stock token, as served by /api/stocks (official list, addresses verified on-chain). */
export interface Stock {
  symbol: string;
  name: string;
  address: Address;
  decimals: 18;
  multiplier: string;
  price: string | null;
  halted: boolean;
  quotedAt: string | null;
}

let cache: Promise<Stock[]> | null = null;

export function loadStocks(): Promise<Stock[]> {
  if (!config.stocksUrl) return Promise.resolve([]);
  cache ??= fetch(`${config.stocksUrl}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((j: { stocks: Stock[] }) => j.stocks)
    .catch((e) => {
      cache = null;
      throw e;
    });
  return cache;
}

export function useStocks(): { stocks: Stock[]; error: string } {
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    loadStocks().then(setStocks).catch((e) => setError(String(e?.message ?? e)));
  }, []);
  return { stocks, error };
}

/** Raw token balances of `owner` for every stock (multicall, failures read as 0). */
export async function stockBalances(owner: Address, stocks: Stock[]): Promise<Map<Address, bigint>> {
  const out = new Map<Address, bigint>();
  for (let i = 0; i < stocks.length; i += 150) {
    const batch = stocks.slice(i, i + 150);
    const r = await publicClient.multicall({
      allowFailure: true,
      contracts: batch.map((s) => ({ address: s.address, abi: erc20Abi, functionName: 'balanceOf', args: [owner] }) as const),
    });
    r.forEach((x, k) => {
      if (x.status === 'success' && (x.result as bigint) > 0n) out.set(batch[k]!.address, x.result as bigint);
    });
  }
  return out;
}

/** USD value of `raw` token units (18 decimals) at the token price. */
export function stockValue(raw: bigint, s: Stock): number | null {
  if (!s.price) return null;
  return (Number(raw) / 1e18) * Number(s.price);
}

/** Share-equivalent units: balance * multiplier (what a brokerage would show). */
export function shareUnits(raw: bigint, s: Stock): number {
  return (Number(raw) / 1e18) * Number(s.multiplier);
}

const stockAbi = [
  { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'ACCESS_CONTROLLED_REGISTRY', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
] as const;
const registryAbi = [{ type: 'function', name: 'isBlocked', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'bool' }] }] as const;

/**
 * Issuer-side checks that would make a stock transfer revert. Run BEFORE signing a withdrawal:
 * a signature that is never mined still burns a one-time key. Returns a reason, or null if clear.
 */
export async function stockPreflight(token: Address, parties: { label: string; address: Address }[]): Promise<string | null> {
  const [paused, registry] = await Promise.all([
    publicClient.readContract({ address: token, abi: stockAbi, functionName: 'paused' }),
    publicClient.readContract({ address: token, abi: stockAbi, functionName: 'ACCESS_CONTROLLED_REGISTRY' }),
  ]);
  if (paused) return 'The issuer has paused transfers of this stock token. Nothing was signed; try again later.';
  const blocked = await Promise.all(parties.map((p) => publicClient.readContract({ address: registry, abi: registryAbi, functionName: 'isBlocked', args: [p.address] })));
  const i = blocked.findIndex(Boolean);
  if (i >= 0) return `The issuer has blocked ${parties[i]!.label} for this stock token. Nothing was signed.`;
  return null;
}

export function usd(n: number | null): string {
  if (n === null) return '—';
  return n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1 ? 4 : 2 });
}
