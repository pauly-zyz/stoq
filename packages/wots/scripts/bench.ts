import { computeLeaves } from '../src/keyset.js';
import { deriveKeySetSeeds, masterSeedFromMnemonicSync, mnemonicFromEntropy } from '../src/seed.js';
const seeds = deriveKeySetSeeds(masterSeedFromMnemonicSync(mnemonicFromEntropy(new Uint8Array(32))), { chainId: 1, vaultIndex: 0, setIndex: 0 });
const t = performance.now();
computeLeaves(seeds);
console.log(`keygen 1024 leaves: ${((performance.now() - t) / 1000).toFixed(2)} s`);
