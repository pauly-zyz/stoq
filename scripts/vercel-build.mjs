// Vercel build (Build Output API v3): static website + two Node functions in ONE deployment.
//   /                -> web/out (Next.js static export, strict CSP)
//   /api/relayer/*   -> relayer/src/vercel.ts   (needs RELAYER_PRIVATE_KEY in Vercel env)
//   /api/indexer/*   -> indexer/src/vercel.ts   (stateless, CDN-cached)
//   /api/monitor     -> indexer/src/monitor-vercel.ts (Vercel Cron every 5 min; alerts to ALERT_WEBHOOK)
//   /api/stocks      -> indexer/src/stocks-vercel.ts (official Robinhood stock list + prices, verified on-chain)
// Security headers live here (vercel.json "headers" are not applied to Build Output API deployments).
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const OUT = '.vercel/output';
const env = { ...process.env, NEXT_PUBLIC_RELAYER_URL: process.env.NEXT_PUBLIC_RELAYER_URL ?? '/api/relayer', NEXT_PUBLIC_INDEXER_URL: process.env.NEXT_PUBLIC_INDEXER_URL ?? '/api/indexer', NEXT_PUBLIC_STOCKS_URL: process.env.NEXT_PUBLIC_STOCKS_URL ?? '/api/stocks' };
execSync('pnpm --filter @stoq/web build', { stdio: 'inherit', env });

rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/static`, { recursive: true });
cpSync('web/out', `${OUT}/static`, { recursive: true });

for (const [name, entry] of [['relayer', 'relayer/src/vercel.ts'], ['indexer', 'indexer/src/vercel.ts'], ['monitor', 'indexer/src/monitor-vercel.ts'], ['stocks', 'indexer/src/stocks-vercel.ts']]) {
  const dir = `${OUT}/functions/api/${name}.func`;
  mkdirSync(dir, { recursive: true });
  await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: `${dir}/index.mjs`,
    legalComments: 'none',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  });
  writeFileSync(`${dir}/.vc-config.json`, JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60 }, null, 2));
  console.log(`function /api/${name} bundled`);
}

const security = {
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
const config = {
  version: 3,
  crons: [{ path: '/api/monitor', schedule: '*/5 * * * *' }],
  routes: [
    { src: '^/(.*)$', headers: security, continue: true },
    // functions: pass the sub-path as a query parameter (robust to how the platform rewrites req.url)
    { src: '^/api/(relayer|indexer)(/.*)?$', dest: '/api/$1?__path=$2' },
    // trailing slash, like the static export expects: /create -> /create/
    { src: '^/(?!api/|_next/)((?:[^/]+/)*[^/.]+)$', status: 308, headers: { Location: '/$1/' } },
    { src: '^/((?:[^/]+/)*)$', dest: '/$1index.html' },
    { handle: 'filesystem' },
    { src: '^/(.*)$', status: 404, dest: '/404.html' },
  ],
};
writeFileSync(`${OUT}/config.json`, JSON.stringify(config, null, 2));
console.log('Build Output API written to', OUT);
