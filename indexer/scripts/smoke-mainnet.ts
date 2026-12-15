// One-off mainnet smoke test: create a throwaway vault, deposit a dust amount, withdraw it with a WOTS+ signature.
// Reads PRIVATE_KEY from contracts/.env. Never prints secrets. The throwaway phrase is random and discarded.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, defineChain, http, parseEther, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { stoqVaultAbi, stoqVaultFactoryAbi } from '@stoq/abi';
import { buildWithdrawMessage, createSigner, deriveKeySetSeeds, masterSeedFromMnemonicSync, mnemonicFromEntropy, signPacked, toHex, ZERO_ADDRESS } from '@stoq/wots';

const env = Object.fromEntries(readFileSync(new URL('../../contracts/.env', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const RPC = 'https://rpc.mainnet.chain.robinhood.com';
const FACTORY = '0x6F6A20Ce6262004705E4248531cBf9Cefa885600' as Address;
const chain = defineChain({ id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http() });
const account = privateKeyToAccount(env.PRIVATE_KEY as Hex);
const wallet = createWalletClient({ chain, account, transport: http(RPC) });

const gp = await pub.getGasPrice();
const fees = { maxFeePerGas: gp * 3n, maxPriorityFeePerGas: 0n };
const signer = createSigner(deriveKeySetSeeds(masterSeedFromMnemonicSync(mnemonicFromEntropy(crypto.getRandomValues(new Uint8Array(32)))), { chainId: 4663n, vaultIndex: 0, setIndex: 0 }));
const root = toHex(signer.root), pubSeed = toHex(signer.pubSeed);
const vault = await pub.readContract({ address: FACTORY, abi: stoqVaultFactoryAbi, functionName: 'predictVault', args: [root, pubSeed] });
let r = await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: FACTORY, abi: stoqVaultFactoryAbi, functionName: 'createVault', args: [root, pubSeed], ...fees }) });
console.log('createVault', r.status, r.transactionHash, 'gas', r.gasUsed, 'vault', vault);
const amount = parseEther('0.0001');
r = await pub.waitForTransactionReceipt({ hash: await wallet.sendTransaction({ to: vault, value: amount, ...fees }) });
console.log('deposit', r.status, r.transactionHash, 'balance', await pub.getBalance({ address: vault }));
const nonce = await pub.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'nonce' });
const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
const to = account.address;
const msg = buildWithdrawMessage({ chainId: 4663n, vault, nonce }, { token: ZERO_ADDRESS, to, amount, relayer: ZERO_ADDRESS, relayerFee: 0n, deadline });
const sig = toHex(signPacked(signer, 0, msg));
await pub.simulateContract({ account, address: vault, abi: stoqVaultAbi, functionName: 'withdraw', args: [ZERO_ADDRESS, to, amount, ZERO_ADDRESS, 0n, deadline, sig] });
r = await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: vault, abi: stoqVaultAbi, functionName: 'withdraw', args: [ZERO_ADDRESS, to, amount, ZERO_ADDRESS, 0n, deadline, sig], ...fees }) });
console.log('withdraw (WOTS+)', r.status, r.transactionHash, 'gas', r.gasUsed);
console.log('vault balance after', await pub.getBalance({ address: vault }), 'leaf0 used', await pub.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'isLeafUsed', args: [0n] }));
// replay must fail
try {
  await pub.simulateContract({ account, address: vault, abi: stoqVaultAbi, functionName: 'withdraw', args: [ZERO_ADDRESS, to, amount, ZERO_ADDRESS, 0n, deadline, sig] });
  console.log('REPLAY ACCEPTED (BAD)');
} catch {
  console.log('replay rejected: ok');
}
