import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = join(__dirname, '../src');

describe('Web Worker / browser portability', () => {
  it('src uses no Node-only APIs and never logs', () => {
    for (const f of readdirSync(src)) {
      const code = readFileSync(join(src, f), 'utf8');
      expect(code, f).not.toMatch(/from ['"]node:|require\(|\bBuffer\b|\bprocess\.|from ['"](fs|path|crypto)['"]/);
      expect(code, f).not.toMatch(/console\./);
    }
  });
});
