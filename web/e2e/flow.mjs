// End-to-end test of the real user flow against a LOCAL anvil chain:
// create (phrase, confirm, keygen in worker, deploy) -> deposit -> unlock -> withdraw -> rotate.
// Run: pnpm --filter @stoq/web e2e   (needs foundry's anvil on PATH and contracts built)
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const ROOT = new URL('..', import.meta.url).pathname;
const RPC = 'http://127.0.0.1:8545';
const rpc = async (method, params = []) => {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
};
const fail = (m) => { console.error('E2E FAIL:', m); cleanup(); process.exit(1); };

// 1. local chain + contracts
const chainProc = spawn('pnpm', ['--filter', '@stoq/devchain', 'start'], { cwd: join(ROOT, '..'), stdio: ['ignore', 'pipe', 'inherit'] });
let out = '';
const stack = await new Promise((res, rej) => {
  chainProc.stdout.on('data', (d) => {
    out += d;
    const m = out.match(/\{[\s\S]*"splitter"[\s\S]*?\}/);
    if (m) res(JSON.parse(m[0]));
  });
  setTimeout(() => rej(new Error('devchain timeout')), 60000);
});
console.log('stack', stack);
let server, browser;
function cleanup() {
  try { browser?.close(); } catch {}
  try { server?.close(); } catch {}
  try { execSync('pkill -f "anvil --port 8545"'); } catch {}
  try { chainProc.kill(); } catch {}
}

// 2. build the site for the local chain
execSync('pnpm build', {
  cwd: ROOT, stdio: 'inherit',
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_NETWORK: 'local', NEXT_PUBLIC_FACTORY_ADDRESS: stack.factory, NEXT_PUBLIC_USDG_ADDRESS: stack.usdg, NEXT_PUBLIC_REGISTRY_ADDRESS: stack.registry },
});

// 3. static server for out/
const OUT = join(ROOT, 'out');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
server = createServer((req, res) => {
  let p = join(OUT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { res.statusCode = 404; return res.end('nf'); }
  res.setHeader('content-type', types[extname(p)] ?? 'application/octet-stream');
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(3999, r));

// 4. browser with an injected EIP-1193 provider backed by anvil's unlocked account #2
const USER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
browser = await chromium.launch();
const page = await browser.newPage();
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));
await page.addInitScript(({ USER, RPC }) => {
  const listeners = {};
  window.ethereum = {
    isMetaMask: false,
    async request({ method, params }) {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [USER];
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
      if (method === 'wallet_requestPermissions' || method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      const j = await r.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code });
      return j.result;
    },
    on(e, f) { (listeners[e] ??= []).push(f); },
    removeListener() {},
  };
}, { USER, RPC });

const BASE = 'http://127.0.0.1:3999';
try {
  // --- create
  await page.goto(`${BASE}/create/`);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Generate recovery phrase' }).click();
  const words = (await page.locator('[data-testid=mnemonic] li span:last-child').allTextContents()).map((w) => w.trim());
  if (words.length !== 24) fail(`expected 24 words, got ${words.length}`);
  await page.getByRole('button', { name: 'I have written it down' }).click();
  // wrong answer first must be rejected
  const inputs = page.locator('[data-testid^=confirm-]');
  for (let i = 0; i < 4; i++) await inputs.nth(i).fill('wrong');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByText('do not match').waitFor();
  for (let i = 0; i < 4; i++) {
    const pos = Number((await inputs.nth(i).getAttribute('data-testid')).split('-')[1]);
    await inputs.nth(i).fill(words[pos]);
  }
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Deploy vault' }).waitFor({ timeout: 60000 });
  console.log('keygen in worker: ok');
  await page.getByRole('button', { name: 'Connect gas wallet' }).click();
  await page.getByRole('button', { name: 'Browser wallet' }).click();
  await page.getByRole('button', { name: /0x3C44/ }).waitFor();
  await page.getByRole('button', { name: 'Deploy vault' }).click();
  await page.getByRole('link', { name: 'Open dashboard' }).waitFor({ timeout: 30000 });
  const vault = (await page.getByRole('link', { name: 'Open dashboard' }).getAttribute('href')).split('address=')[1];
  const code = await rpc('eth_getCode', [vault, 'latest']);
  if (!code || code === '0x') fail('vault not deployed');
  console.log('vault deployed:', vault);

  // --- dashboard: deposit 2 ETH
  await page.getByRole('link', { name: 'Open dashboard' }).click();
  await page.getByText('Unused keys').waitFor();
  await page.locator('section', { hasText: 'Deposit' }).getByPlaceholder('0.0').fill('2');
  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  for (let i = 0; i < 50 && BigInt(await rpc('eth_getBalance', [vault, 'latest'])) === 0n; i++) await page.waitForTimeout(200);
  if (BigInt(await rpc('eth_getBalance', [vault, 'latest'])) !== 2n * 10n ** 18n) fail('deposit failed');
  console.log('deposit: ok');

  // --- unlock with phrase and withdraw 0.5 ETH
  await page.getByTestId('unlock-phrase').fill(words.join(' '));
  await page.getByRole('button', { name: 'Unlock with phrase' }).click();
  await page.getByText('Unlocked in a background worker').waitFor({ timeout: 60000 });
  const RECIP = '0x00000000000000000000000000000000000e2e01';
  const w = page.locator('section', { hasText: 'Sign and withdraw' });
  await w.getByLabel('Recipient').fill(RECIP);
  await w.getByLabel('Amount').fill('0.5');
  await page.getByRole('button', { name: 'Sign and withdraw' }).click();
  await page.getByText('Withdrawal: confirmed.').waitFor({ timeout: 30000 });
  const got = BigInt(await rpc('eth_getBalance', [RECIP, 'latest']));
  if (got !== 5n * 10n ** 17n) fail(`recipient got ${got}`);
  console.log('withdraw signed by WOTS+ in browser, verified on-chain: ok');

  // --- rotate key set
  await page.getByRole('button', { name: 'Rotate now' }).click();
  await page.getByText('Key rotation: confirmed.').waitFor({ timeout: 60000 });
  await page.getByText('key set #1').waitFor({ timeout: 20000 });
  console.log('rotation: ok');

  // --- withdraw again with the new key set
  await w.getByLabel('Amount').fill('0.25');
  await page.getByRole('button', { name: 'Sign and withdraw' }).click();
  await page.getByText('Withdrawal: confirmed.').waitFor({ timeout: 30000 });
  const got2 = BigInt(await rpc('eth_getBalance', [RECIP, 'latest']));
  if (got2 !== 75n * 10n ** 16n) fail(`after rotation recipient has ${got2}`);
  console.log('withdraw with rotated key set: ok');

  // seed never persisted in plaintext
  const ls = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  if (words.slice(0, 3).every((x) => ls.includes(x)) && ls.includes(words.join(' '))) fail('mnemonic found in localStorage');
  const cspErrors = consoleErrors.filter((e) => /Content Security Policy|CSP/i.test(e));
  if (cspErrors.length) fail(`CSP violations: ${cspErrors.join(' | ')}`);
  await page.screenshot({ path: join(ROOT, 'e2e', 'dashboard.png'), fullPage: true });
  console.log('E2E PASS');
} catch (e) {
  await page.screenshot({ path: join(ROOT, 'e2e', 'failure.png'), fullPage: true }).catch(() => {});
  console.error(consoleErrors.slice(-10).join('\n'));
  fail(e.stack || String(e));
}
cleanup();
process.exit(0);
