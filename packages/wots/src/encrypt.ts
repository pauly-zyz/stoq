/**
 * Optional encrypted-at-rest mnemonic storage, SPEC.md §11.
 * AES-256-GCM, key from PBKDF2-HMAC-SHA256 with >= 600k iterations. WebCrypto
 * only (browser, Web Worker, Node >= 20).
 */
import { fromHex, toHex, utf8 } from './bytes.js';

export const MIN_PBKDF2_ITERATIONS = 600_000;
const AAD = utf8('STOQ/v1/seed-vault');

export interface EncryptedSeed {
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ct: string;
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('WebCrypto not available');
  return s;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', utf8(password) as BufferSource, 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptMnemonic(mnemonic: string, password: string, iterations = MIN_PBKDF2_ITERATIONS): Promise<EncryptedSeed> {
  if (iterations < MIN_PBKDF2_ITERATIONS) throw new Error(`iterations must be >= ${MIN_PBKDF2_ITERATIONS}`);
  if (password.length === 0) throw new Error('empty password');
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const pt = utf8(mnemonic);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: AAD as BufferSource }, key, pt as BufferSource));
  pt.fill(0);
  return { v: 1, kdf: 'PBKDF2-SHA256', iterations, salt: toHex(salt), iv: toHex(iv), ct: toHex(ct) };
}

/** Throws on wrong password / tampering (does not reveal which). */
export async function decryptMnemonic(enc: EncryptedSeed, password: string): Promise<string> {
  if (enc.v !== 1 || enc.kdf !== 'PBKDF2-SHA256') throw new Error('unsupported format');
  if (!Number.isInteger(enc.iterations) || enc.iterations < MIN_PBKDF2_ITERATIONS) throw new Error('iterations too low');
  const salt = fromHex(enc.salt);
  const iv = fromHex(enc.iv);
  if (salt.length !== 16 || iv.length !== 12) throw new Error('bad salt/iv');
  const key = await deriveKey(password, salt, enc.iterations);
  let pt: Uint8Array;
  try {
    pt = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: AAD as BufferSource }, key, fromHex(enc.ct) as BufferSource));
  } catch {
    throw new Error('decryption failed');
  }
  const s = new TextDecoder().decode(pt);
  pt.fill(0);
  return s;
}
