'use client';
import { type Address, type Hex } from 'viem';
import { stoqVaultAbi, erc20Abi } from '@stoq/abi';
import { countAvailableLeaves, nextAvailableLeaf } from '@stoq/wots';
import { publicClient } from './wagmi';
import { config, ZERO } from './config';
import { store } from './storage';

export interface VaultState {
  root: Hex;
  pubSeed: Hex;
  nonce: bigint;
  keySetIndex: number;
  delay: bigint;
  usedWords: readonly bigint[];
  eth: bigint;
  usdg: bigint | null;
}

export async function readVault(vault: Address): Promise<VaultState> {
  const c = { address: vault, abi: stoqVaultAbi } as const;
  const [root, pubSeed, nonce, keySetIndex, delay, usedWords, eth, usdg] = await Promise.all([
    publicClient.readContract({ ...c, functionName: 'root' }),
    publicClient.readContract({ ...c, functionName: 'pubSeed' }),
    publicClient.readContract({ ...c, functionName: 'nonce' }),
    publicClient.readContract({ ...c, functionName: 'keySetIndex' }),
    publicClient.readContract({ ...c, functionName: 'delay' }),
    publicClient.readContract({ ...c, functionName: 'usedLeafWords' }),
    publicClient.getBalance({ address: vault }),
    config.usdg ? publicClient.readContract({ address: config.usdg, abi: erc20Abi, functionName: 'balanceOf', args: [vault] }) : Promise.resolve(null),
  ]);
  return { root, pubSeed, nonce, keySetIndex: Number(keySetIndex), delay, usedWords, eth, usdg };
}

export async function tokenInfo(token: Address, vault: Address) {
  const [symbol, decimals, balance] = await Promise.all([
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }),
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }),
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [vault] }),
  ]);
  return { symbol, decimals, balance };
}

function usedOnChain(words: readonly bigint[]) {
  return (i: number) => ((words[i >> 8] ?? 0n) >> BigInt(i & 255)) & 1n ? true : false;
}

/** Leaves burned according to the indexer (reverted txs etc.), if an indexer is configured. */
export async function indexerBurned(vault: Address, setIndex: number): Promise<Set<number>> {
  if (!config.indexerUrl) return new Set();
  try {
    const r = await fetch(`${config.indexerUrl}/vaults/${vault}/burned?keySetIndex=${setIndex}`);
    if (!r.ok) return new Set();
    return new Set(((await r.json()) as { leaf: number }[]).map((x) => x.leaf));
  } catch {
    return new Set();
  }
}

export async function leafStatus(vault: Address, s: VaultState) {
  const burned = store.burned(vault, s.keySetIndex);
  for (const l of await indexerBurned(vault, s.keySetIndex)) burned.add(l);
  const used = usedOnChain(s.usedWords);
  return { next: nextAvailableLeaf(used, burned), available: countAvailableLeaves(used, burned) };
}

export { ZERO };
