import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixtureJson } from '../scripts/fixture-lib.js';
import { buildMessage, verify, type Hex } from '../src/index.js';

const path = join(__dirname, '../../../contracts/test/fixtures/wots_vectors.json');

describe('Solidity fixture', () => {
  const committed = readFileSync(path, 'utf8');
  const fx = JSON.parse(committed);

  it('committed fixture is up to date with the library', () => {
    expect(committed).toBe(fixtureJson());
  });
  it('all valid cases verify, all invalid cases are rejected', () => {
    const pk = { root: fx.root as Hex, pubSeed: fx.pubSeed as Hex };
    for (const c of fx.cases) {
      expect(buildMessage({ domainTag: c.domainTag, chainId: BigInt(c.chainId), vault: c.vault, nonce: BigInt(c.nonce), payload: c.payload })).toEqual(
        Uint8Array.from(Buffer.from(c.message.slice(2), 'hex')),
      );
      expect(verify(pk, c.message, c.signature.packed), c.name).toBe(true);
    }
    expect(fx.invalid.length).toBeGreaterThanOrEqual(8);
    for (const c of fx.invalid) expect(verify(pk, c.message, c.packed), c.name).toBe(false);
  });
});
