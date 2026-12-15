import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChildProcess } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createPublicClient, createWalletClient, encodeFunctionData, http, parseEther, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { stoqVaultAbi, stoqVaultFactoryAbi } from '@stoq/abi';
import { DEV_KEYS, deployStack, devChain, startAnvil, type Stack } from '@stoq/devchain';
import { buildWithdrawMessage, createSigner, deriveKeySetSeeds, masterSeedFromMnemonicSync, mnemonicFromEntropy, signPacked, toHex, ZERO_ADDRESS, type Signer } from '@stoq/wots';
import { openDb, type Db } from '../src/db.js';
import { syncOnce } from '../src/sync.js';
import { createApi } from '../src/api.js';

const PORT = 18546;
const chain = devChain(PORT);
const pub = createPublicClient({ chain, transport: http() });
const user = createWalletClient({ chain, account: privateKeyToAccount(DEV_KEYS.user), transport: http() });
const to = '0x000000000000000000000000000000000000cafe' as Address;

let anvil: ChildProcess;
let stack: Stack;
let signer: Signer;
let vault: Address;
let db: Db;
let api: Server;
let url: string;

async function withdraw(leaf: number, amount: bigint, deadline: bigint, gas?: bigint) {
  const nonce = await pub.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'nonce' });
  const msg = buildWithdrawMessage({ chainId: 31337n, vault, nonce }, { token: ZERO_ADDRESS, to, amount, relayer: ZERO_ADDRESS, relayerFee: 0n, deadline });
  const data = encodeFunctionData({ abi: stoqVaultAbi, functionName: 'withdraw', args: [ZERO_ADDRESS, to, amount, ZERO_ADDRESS, 0n, deadline, toHex(signPacked(signer, leaf, msg))] });
  const hash = await user.sendTransaction({ to: vault, data, gas });
  return pub.waitForTransactionReceipt({ hash });
}

beforeAll(async () => {
  anvil = await startAnvil(PORT);
  stack = await deployStack(PORT);
  signer = createSigner(deriveKeySetSeeds(masterSeedFromMnemonicSync(mnemonicFromEntropy(new Uint8Array(32).fill(4))), { chainId: 31337n, vaultIndex: 0, setIndex: 0 }));
  await pub.waitForTransactionReceipt({ hash: await user.writeContract({ address: stack.factory, abi: stoqVaultFactoryAbi, functionName: 'createVault', args: [toHex(signer.root), toHex(signer.pubSeed)] }) });
  vault = await pub.readContract({ address: stack.factory, abi: stoqVaultFactoryAbi, functionName: 'predictVault', args: [toHex(signer.root), toHex(signer.pubSeed)] });
  await pub.waitForTransactionReceipt({ hash: await user.sendTransaction({ to: vault, value: parseEther('3') }) });
  db = openDb(':memory:');
  api = createApi({ db, client: pub as never, tvlTokens: [stack.usdg], allowedOrigins: [], tvlCacheMs: 0 });
  await new Promise<void>((r) => api.listen(0, r));
  url = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

afterAll(() => {
  api?.close();
  anvil?.kill();
});

describe('indexer (anvil)', () => {
  it('indexes vaults, events, TVL and leaves burned by reverted transactions', async () => {
    const ok = await withdraw(0, parseEther('1'), BigInt(Math.floor(Date.now() / 1000) + 600));
    expect(ok.status).toBe('success');
    // A transaction that reverts (deadline passed) still reveals the signature for leaf 1.
    const bad = await withdraw(1, parseEther('1'), 1n, 600_000n);
    expect(bad.status).toBe('reverted');

    await syncOnce(pub as never, db, { factory: stack.factory, startBlock: 0n });

    const stats = (await (await fetch(`${url}/stats`)).json()) as { vaults: number; withdrawals: number; tvl: Record<string, string> };
    expect(stats.vaults).toBe(1);
    expect(stats.withdrawals).toBe(1);
    expect(stats.tvl.ETH).toBe(parseEther('2').toString());
    expect(stats.tvl[stack.usdg]).toBe('0');

    const events = (await (await fetch(`${url}/vaults/${vault}/events`)).json()) as { kind: string }[];
    expect(events.map((e) => e.kind)).toEqual(['Withdrawn', 'Received', 'Initialized']);

    const burned = (await (await fetch(`${url}/vaults/${vault}/burned?keySetIndex=0`)).json()) as { leaf: number; reverted: boolean }[];
    expect(burned).toEqual([
      expect.objectContaining({ leaf: 0, reverted: false }),
      expect.objectContaining({ leaf: 1, reverted: true }),
    ]);
    // on-chain bitmap knows only leaf 0 — the indexer is what protects leaf 1 after a seed-only recovery
    expect(await pub.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'isLeafUsed', args: [1n] })).toBe(false);
  });

  it('is idempotent and resumes from the cursor', async () => {
    const c1 = await syncOnce(pub as never, db, { factory: stack.factory, startBlock: 0n });
    const c2 = await syncOnce(pub as never, db, { factory: stack.factory, startBlock: 0n });
    expect(c2).toBe(c1);
    const n = (db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n;
    expect(n).toBe(3);
  });

  it('rejects bad paths', async () => {
    expect((await fetch(`${url}/vaults/0x1234/events`)).status).toBe(404);
    expect((await fetch(`${url}/stats`, { method: 'POST' })).status).toBe(405);
  });
});
