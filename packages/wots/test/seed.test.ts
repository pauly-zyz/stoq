import { describe, expect, it } from 'vitest';
import { pbkdf2Sync } from 'node:crypto';
import { keccak_256 } from '@noble/hashes/sha3.js';
import {
  concat, deriveKeySetSeeds, generateMnemonic, masterSeedFromMnemonic, masterSeedFromMnemonicSync, mnemonicFromEntropy, toHex, u256, u32, utf8, validateMnemonic,
} from '../src/index.js';
import { TEST_MNEMONIC } from './helpers.js';

describe('BIP39 seed (SPEC §10)', () => {
  it('generates valid, distinct 24-word mnemonics', () => {
    const a = generateMnemonic(), b = generateMnemonic();
    expect(a.split(' ')).toHaveLength(24);
    expect(validateMnemonic(a)).toBe(true);
    expect(a).not.toBe(b);
  });
  it('all-zero entropy is the standard "abandon … art" vector', () => {
    expect(TEST_MNEMONIC).toBe('abandon '.repeat(23) + 'art');
  });
  it('rejects bad checksum, 12 words, unknown words', () => {
    expect(validateMnemonic('abandon '.repeat(24).trim())).toBe(false);
    expect(validateMnemonic('abandon '.repeat(11) + 'about')).toBe(false);
    expect(validateMnemonic(TEST_MNEMONIC.replace('art', 'xyzzy'))).toBe(false);
    expect(() => masterSeedFromMnemonicSync('abandon '.repeat(11) + 'about')).toThrow('invalid mnemonic');
  });
  it('error message never contains the mnemonic', () => {
    const bad = TEST_MNEMONIC.replace('art', 'zoo');
    try { masterSeedFromMnemonicSync(bad); } catch (e) { expect(String(e)).not.toContain('abandon'); }
  });
  it('master seed = PBKDF2-HMAC-SHA512(mnemonic, "mnemonic", 2048) (independent Node implementation)', async () => {
    const ref = pbkdf2Sync(TEST_MNEMONIC, 'mnemonic', 2048, 64, 'sha512');
    expect(toHex(await masterSeedFromMnemonic(TEST_MNEMONIC))).toBe('0x' + ref.toString('hex'));
    expect(toHex(masterSeedFromMnemonicSync(TEST_MNEMONIC))).toBe('0x' + ref.toString('hex'));
  });
  it('skSeed / pubSeed byte layout', () => {
    const ms = masterSeedFromMnemonicSync(mnemonicFromEntropy(new Uint8Array(32).fill(9)));
    const ctx = concat(u256(42161n), u32(3), u32(7));
    const s = deriveKeySetSeeds(ms, { chainId: 42161n, vaultIndex: 3, setIndex: 7 });
    expect(toHex(s.skSeed)).toBe(toHex(keccak_256(concat(utf8('STOQ/v1/sk_seed'), ms, ctx))));
    expect(toHex(s.pubSeed)).toBe(toHex(keccak_256(concat(utf8('STOQ/v1/pub_seed'), ms, ctx))));
  });
});
