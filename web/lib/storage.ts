'use client';
/**
 * Browser persistence. Only these ever touch localStorage:
 *  - the ENCRYPTED mnemonic (AES-GCM, PBKDF2 ≥ 600k) — optional, user's choice;
 *  - public data: cached Merkle leaves, burned-leaf sets, known vaults.
 * The plaintext mnemonic is never stored.
 */
import type { EncryptedSeed, Hex } from '@stoq/wots';

const P = 'stoq:v1:';

function get<T>(k: string): T | null {
  try {
    const v = localStorage.getItem(P + k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function set(k: string, v: unknown): void {
  localStorage.setItem(P + k, JSON.stringify(v));
}

export interface VaultRecord {
  address: Hex;
  chainId: number;
  vaultIndex: number;
}

export const store = {
  vaults(): VaultRecord[] {
    return get<VaultRecord[]>('vaults') ?? [];
  },
  addVault(v: VaultRecord): void {
    const all = store.vaults().filter((x) => x.address.toLowerCase() !== v.address.toLowerCase() || x.chainId !== v.chainId);
    set('vaults', [...all, v]);
  },
  encryptedSeed(vault: string): EncryptedSeed | null {
    return get<EncryptedSeed>(`seed:${vault.toLowerCase()}`);
  },
  setEncryptedSeed(vault: string, e: EncryptedSeed): void {
    set(`seed:${vault.toLowerCase()}`, e);
  },
  removeEncryptedSeed(vault: string): void {
    localStorage.removeItem(P + `seed:${vault.toLowerCase()}`);
  },
  leaves(vault: string, setIndex: number): Hex[] | null {
    return get<Hex[]>(`leaves:${vault.toLowerCase()}:${setIndex}`);
  },
  setLeaves(vault: string, setIndex: number, leaves: Hex[]): void {
    set(`leaves:${vault.toLowerCase()}:${setIndex}`, leaves);
  },
  burned(vault: string, setIndex: number): Set<number> {
    return new Set(get<number[]>(`burned:${vault.toLowerCase()}:${setIndex}`) ?? []);
  },
  /** SPEC §12: called BEFORE a signature is requested from the worker. Never removed. */
  burn(vault: string, setIndex: number, leaf: number): void {
    const s = store.burned(vault, setIndex);
    s.add(leaf);
    set(`burned:${vault.toLowerCase()}:${setIndex}`, [...s]);
  },
};
