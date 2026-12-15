import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChildProcess } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { createPublicClient, createWalletClient, http, parseEther, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { stoqVaultFactoryAbi, stoqVaultAbi, erc20Abi } from '@stoq/abi';
import { DEV_KEYS, deployStack, devChain, startAnvil, type Stack } from '@stoq/devchain';
import {
  buildWithdrawMessage, createSigner, deriveKeySetSeeds, masterSeedFromMnemonicSync, mnemonicFromEntropy, signPacked, toHex, type Signer,
} from '@stoq/wots';
import { createRelayerServer } from '../src/server.js';
import type { Server } from 'node:http';

const PORT = 18545;
const chain = devChain(PORT);
const pub = createPublicClient({ chain, transport: http() });
const relayerAcct = privateKeyToAccount(DEV_KEYS.relayer);
const user = createWalletClient({ chain, account: privateKeyToAccount(DEV_KEYS.user), transport: http() });
const recipient = '0x000000000000000000000000000000000000bEEF' as Address;

let anvil: ChildProcess;
let stack: Stack;
let signer: Signer;
let vault: Address;
let server: Server;
let url: string;
let leaf = 0;

const mintAbi = [{ type: 'function', name: 'mint', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' }] as const;

beforeAll(async () => {
  anvil = await startAnvil(PORT);
  stack = await deployStack(PORT);
  signer = createSigner(deriveKeySetSeeds(masterSeedFromMnemonicSync(mnemonicFromEntropy(new Uint8Array(32).fill(3))), { chainId: 31337n, vaultIndex: 0, setIndex: 0 }));
  const h = await user.writeContract({ address: stack.factory, abi: stoqVaultFactoryAbi, functionName: 'createVault', args: [toHex(signer.root), toHex(signer.pubSeed)] });
  await pub.waitForTransactionReceipt({ hash: h });
  vault = await pub.readContract({ address: stack.factory, abi: stoqVaultFactoryAbi, functionName: 'predictVault', args: [toHex(signer.root), toHex(signer.pubSeed)] });
  await pub.waitForTransactionReceipt({ hash: await user.sendTransaction({ to: vault, value: parseEther('5') }) });
  await pub.waitForTransactionReceipt({ hash: await user.writeContract({ address: stack.usdg, abi: mintAbi, functionName: 'mint', args: [vault, 1_000_000_000n] }) });

  server = createRelayerServer({
    deps: {
      publicClient: pub as never,
      walletClient: createWalletClient({ chain, account: relayerAcct, transport: http() }),
      factory: stack.factory,
      chainId: 31337n,
      minFees: new Map([[stack.usdg.toLowerCase(), 100_000n], ['0x0000000000000000000000000000000000000000', parseEther('0.0001')]]),
    },
    rateLimitIp: 1000,
    rateLimitVault: 8,
    allowedOrigins: ['https://app.example'],
  });
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server?.close();
  anvil?.kill();
});

async function req(token: Address, amount: bigint, fee: bigint, opts: { relayer?: Address; deadline?: bigint; tamper?: boolean } = {}) {
  const nonce = await pub.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'nonce' });
  const deadline = opts.deadline ?? BigInt(Math.floor(Date.now() / 1000) + 600);
  const relayer = opts.relayer ?? relayerAcct.address;
  const msg = buildWithdrawMessage({ chainId: 31337n, vault, nonce }, { token, to: recipient, amount, relayer, relayerFee: fee, deadline });
  const sig = signPacked(signer, leaf++, msg);
  const body = { vault, token, to: recipient, amount: (opts.tamper ? amount + 1n : amount).toString(), relayer, relayerFee: fee.toString(), deadline: deadline.toString(), signature: toHex(sig) };
  const r = await fetch(`${url}/relay/withdraw`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as { hash?: Hex; error?: string } };
}

describe('relayer (anvil end-to-end)', () => {
  it('relays a gasless USDG withdrawal and gets paid the signed fee', async () => {
    const before = await pub.readContract({ address: stack.usdg, abi: erc20Abi, functionName: 'balanceOf', args: [relayerAcct.address] });
    const r = await req(stack.usdg, 50_000_000n, 200_000n);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await pub.waitForTransactionReceipt({ hash: r.body.hash! });
    expect(await pub.readContract({ address: stack.usdg, abi: erc20Abi, functionName: 'balanceOf', args: [recipient] })).toBe(50_000_000n);
    const after = await pub.readContract({ address: stack.usdg, abi: erc20Abi, functionName: 'balanceOf', args: [relayerAcct.address] });
    expect(after - before).toBe(200_000n);
  });

  it('relays an ETH withdrawal', async () => {
    const r = await req('0x0000000000000000000000000000000000000000', parseEther('1'), parseEther('0.001'));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await pub.waitForTransactionReceipt({ hash: r.body.hash! });
    expect(await pub.getBalance({ address: recipient })).toBe(parseEther('1'));
  });

  it('rejects without spending gas: wrong relayer, low fee, tampered amount, insufficient balance', async () => {
    const nonceBefore = await pub.getTransactionCount({ address: relayerAcct.address });
    expect((await req(stack.usdg, 1n, 200_000n, { relayer: recipient })).status).toBe(400);
    expect((await req(stack.usdg, 1n, 1n)).body.error).toMatch(/below minimum/);
    const t = await req(stack.usdg, 1n, 200_000n, { tamper: true });
    expect(t.status).toBe(400);
    expect(t.body.error).toMatch(/invalid signature/);
    const big = await req(stack.usdg, 10n ** 15n, 200_000n); // more than the vault holds -> simulation fails
    expect(big.status).toBe(422);
    expect(await pub.getTransactionCount({ address: relayerAcct.address })).toBe(nonceBefore);
  });

  it('validates input and serves /info and CORS', async () => {
    const bad = await fetch(`${url}/relay/withdraw`, { method: 'POST', body: '{"vault":"nope"}' });
    expect(bad.status).toBe(400);
    const info = await fetch(`${url}/info`, { headers: { origin: 'https://app.example' } });
    expect(info.headers.get('access-control-allow-origin')).toBe('https://app.example');
    expect(((await info.json()) as { relayer: string }).relayer).toBe(relayerAcct.address);
    const evil = await fetch(`${url}/info`, { headers: { origin: 'https://evil.example' } });
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rate-limits per vault', async () => {
    const results = [];
    for (let i = 0; i < 10; i++) results.push((await req(stack.usdg, 1n, 1n)).status);
    expect(results).toContain(429);
  });
});
