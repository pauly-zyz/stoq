import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureJson } from './fixture-lib.js';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../contracts/test/fixtures/wots_vectors.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, fixtureJson());
console.log(`wrote ${out}`);
