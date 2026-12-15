// Post-build: inject a strict Content-Security-Policy <meta> into every exported HTML page.
// Inline scripts emitted by Next are allowed by SHA-256 hash only (no 'unsafe-inline'),
// third-party script origins are not allowed at all, and network access is limited to
// the configured RPC / relayer / indexer origins. Seed material can therefore not be
// exfiltrated by injected or third-party scripts.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = new URL('../out/', import.meta.url).pathname;

function origin(u) {
  try {
    return u ? new URL(u).origin : null;
  } catch {
    return null;
  }
}

const presetRpc = {
  'robinhood-mainnet': 'https://rpc.mainnet.chain.robinhood.com',
  'robinhood-testnet': 'https://rpc.testnet.chain.robinhood.com',
  local: 'http://127.0.0.1:8545',
}[process.env.NEXT_PUBLIC_NETWORK || 'robinhood-mainnet'];

const connect = new Set(["'self'"]);
for (const u of [process.env.NEXT_PUBLIC_RPC_URL || presetRpc, process.env.NEXT_PUBLIC_RELAYER_URL, process.env.NEXT_PUBLIC_INDEXER_URL]) {
  const o = origin(u);
  if (o) connect.add(o);
}

function walk(d) {
  return readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.html') ? [p] : [];
  });
}

let pages = 0;
for (const file of walk(OUT)) {
  let html = readFileSync(file, 'utf8');
  const hashes = new Set();
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    hashes.add(`'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  }
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${[...hashes].join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${[...connect].join(' ')}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
  html = html.replace(/<head>/, `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`);
  writeFileSync(file, html);
  pages++;
}
console.log(`CSP injected into ${pages} pages; connect-src: ${[...connect].join(' ')}`);
