import { createSigner, deriveKeySetSeeds, masterSeedFromMnemonicSync, mnemonicFromEntropy, type Signer } from '../src/index.js';

export const TEST_MNEMONIC = mnemonicFromEntropy(new Uint8Array(32));
export const TEST_MNEMONIC_2 = mnemonicFromEntropy(new Uint8Array(32).fill(0x7f));

let cached: Signer | undefined;
/** Shared signer for chainId 31337, vault 0, set 0 (keygen ~1.5 s). */
export function testSigner(): Signer {
  cached ??= createSigner(deriveKeySetSeeds(masterSeedFromMnemonicSync(TEST_MNEMONIC), { chainId: 31337n, vaultIndex: 0, setIndex: 0 }));
  return cached;
}
