import { describe, expect, it } from 'vitest';
import { decryptMnemonic, encryptMnemonic, fromHex, MIN_PBKDF2_ITERATIONS, toHex } from '../src/index.js';
import { TEST_MNEMONIC } from './helpers.js';

describe('encrypted seed storage (SPEC §11)', () => {
  it('round-trips with >= 600k iterations and never stores plaintext', async () => {
    const enc = await encryptMnemonic(TEST_MNEMONIC, 'correct horse');
    expect(enc.iterations).toBeGreaterThanOrEqual(600_000);
    expect(JSON.stringify(enc)).not.toContain('abandon');
    expect(await decryptMnemonic(enc, 'correct horse')).toBe(TEST_MNEMONIC);
  });
  it('wrong password / tampered ciphertext / weakened params fail', async () => {
    const enc = await encryptMnemonic(TEST_MNEMONIC, 'pw');
    await expect(decryptMnemonic(enc, 'pw2')).rejects.toThrow('decryption failed');
    const ct = fromHex(enc.ct); ct[0] = ct[0]! ^ 1;
    await expect(decryptMnemonic({ ...enc, ct: toHex(ct) }, 'pw')).rejects.toThrow();
    await expect(decryptMnemonic({ ...enc, iterations: 1000 }, 'pw')).rejects.toThrow('iterations too low');
    await expect(encryptMnemonic(TEST_MNEMONIC, 'pw', MIN_PBKDF2_ITERATIONS - 1)).rejects.toThrow();
    await expect(encryptMnemonic(TEST_MNEMONIC, '')).rejects.toThrow();
  });
  it('fresh salt and iv every time', async () => {
    const a = await encryptMnemonic(TEST_MNEMONIC, 'pw');
    const b = await encryptMnemonic(TEST_MNEMONIC, 'pw');
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
  });
});
