/**
 * Local development chain (anvil) + full Stoq stack deployment, for tests and
 * local end-to-end runs. Never used against a real network.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createTestClient, createWalletClient, defineChain, http, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../contracts/out');

/** Anvil's well-known public dev keys (test only). */
export const DEV_KEYS = {
  deployer: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  relayer: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  user: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  treasury: '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6',
} as const satisfies Record<string, Hex>;

export function artifact(name: string, file = `${name}.sol`): { abi: unknown[]; bytecode: Hex } {
  const j = JSON.parse(readFileSync(join(OUT, file, `${name}.json`), 'utf8'));
  return { abi: j.abi, bytecode: j.bytecode.object };
}

export function devChain(port: number) {
  return defineChain({
    id: 31337,
    name: 'Anvil (local)',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [`http://127.0.0.1:${port}`] } },
  });
}

export async function startAnvil(port: number): Promise<ChildProcess> {
  const bin = process.env.ANVIL_BIN || 'anvil';
  const p = spawn(bin, ['--port', String(port), '--silent', '--hardfork', 'cancun'], { stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
      if (r.ok) return p;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  p.kill();
  throw new Error('anvil did not start');
}

export interface Stack {
  factory: Address;
  usdg: Address;
  registry: Address;
  stoq: Address;
  staking: Address;
  splitter: Address;
}

export async function deployStack(port: number, opts: { feeBps?: bigint } = {}): Promise<Stack> {
  const chain = devChain(port);
  const deployer = privateKeyToAccount(DEV_KEYS.deployer);
  const treasury = privateKeyToAccount(DEV_KEYS.treasury).address;
  const pub = createPublicClient({ chain, transport: http() });
  const wallet = createWalletClient({ chain, account: deployer, transport: http() });

  async function deploy(name: string, args: unknown[], file?: string): Promise<Address> {
    const a = artifact(name, file);
    const hash = await wallet.deployContract({ abi: a.abi as never, bytecode: a.bytecode, args: args as never });
    const rc = await pub.waitForTransactionReceipt({ hash });
    if (!rc.contractAddress) throw new Error(`deploy ${name} failed`);
    return rc.contractAddress;
  }

  const stoq = await deploy('StoqToken', [treasury]);
  const staking = await deploy('StoqStaking', [stoq]);
  const splitter = await deploy('FeeSplitter', [staking, treasury, 3000n]);
  const factory = await deploy('StoqVaultFactory', [deployer.address, opts.feeBps ?? 0n, splitter]);
  const usdg = await deploy('MockUSDG', [], 'MockUSDG.sol');
  const registry = await deploy('EmergencyMigrationRegistry', [deployer.address, factory]);
  return { factory, usdg, registry, stoq, staking, splitter };
}

export function testClient(port: number) {
  return createTestClient({ chain: devChain(port), mode: 'anvil', transport: http() });
}
