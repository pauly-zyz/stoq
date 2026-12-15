/**
 * PQ seed handling, SPEC.md §10. The mnemonic, master seed and skSeed are
 * SECRET: never log them, never send them anywhere.
 */
import { entropyToMnemonic, generateMnemonic as bip39Generate, mnemonicToSeed, mnemonicToSeedSync, validateMnemonic as bip39Validate } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { keccak256 } from './hash.js';
import { concat, u256, u32, utf8 } from './bytes.js';
import type { KeySetSeeds } from './keyset.js';

export const MNEMONIC_WORDS = 24;
export { wordlist as ENGLISH_WORDLIST };

/** New random 24-word mnemonic (256-bit entropy, CSPRNG via WebCrypto). */
export function generateMnemonic(): string {
  return bip39Generate(wordlist, 256);
}

export function mnemonicFromEntropy(entropy: Uint8Array): string {
  if (entropy.length !== 32) throw new Error('entropy must be 32 bytes');
  return entropyToMnemonic(entropy, wordlist);
}

/** Valid only for 24-word English mnemonics with a correct checksum. */
export function validateMnemonic(mnemonic: string): boolean {
  const norm = normalizeMnemonic(mnemonic);
  return norm.split(' ').length === MNEMONIC_WORDS && bip39Validate(norm, wordlist);
}

/** Lowercase, trim, collapse whitespace. */
export function normalizeMnemonic(mnemonic: string): string {
  return mnemonic.trim().toLowerCase().split(/\s+/).join(' ');
}

function checked(mnemonic: string): string {
  const norm = normalizeMnemonic(mnemonic);
  if (!validateMnemonic(norm)) throw new Error('invalid mnemonic'); // never echo the mnemonic
  return norm;
}

/** BIP39 seed (64 bytes), empty passphrase. */
export async function masterSeedFromMnemonic(mnemonic: string): Promise<Uint8Array> {
  return mnemonicToSeed(checked(mnemonic), '');
}

export function masterSeedFromMnemonicSync(mnemonic: string): Uint8Array {
  return mnemonicToSeedSync(checked(mnemonic), '');
}

export interface KeySetContext {
  chainId: bigint | number;
  vaultIndex: number;
  setIndex: number;
}

function ctxBytes(c: KeySetContext): Uint8Array {
  return concat(u256(c.chainId), u32(c.vaultIndex), u32(c.setIndex));
}

/** skSeed / pubSeed for one key set. */
export function deriveKeySetSeeds(masterSeed: Uint8Array, ctx: KeySetContext): KeySetSeeds {
  if (masterSeed.length !== 64) throw new Error('masterSeed must be 64 bytes');
  const c = ctxBytes(ctx);
  return {
    skSeed: keccak256(concat(utf8('STOQ/v1/sk_seed'), masterSeed, c)),
    pubSeed: keccak256(concat(utf8('STOQ/v1/pub_seed'), masterSeed, c)),
  };
}
