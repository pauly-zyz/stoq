'use client';
import { getWalletClient, switchChain } from 'wagmi/actions';
import type { Abi, Address, Hex } from 'viem';
import { wagmiConfig, publicClient } from './wagmi';
import { config } from './config';

/** Send a contract call from the connected gas wallet and wait for it. */
export async function writeAndWait(args: { address: Address; abi: Abi; functionName: string; args: readonly unknown[]; value?: bigint }): Promise<Hex> {
  const wc = await getWalletClient(wagmiConfig);
  if (!wc) throw new Error('Connect a gas wallet first');
  if (wc.chain?.id !== config.chain.id) await switchChain(wagmiConfig, { chainId: config.chain.id });
  // simulate first so obvious failures never cost gas
  const { request } = await publicClient.simulateContract({ ...args, account: wc.account } as never);
  const hash = await wc.writeContract(request as never);
  const rc = await publicClient.waitForTransactionReceipt({ hash });
  if (rc.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
  return hash;
}

export async function sendEthAndWait(to: Address, value: bigint): Promise<Hex> {
  const wc = await getWalletClient(wagmiConfig);
  if (!wc) throw new Error('Connect a gas wallet first');
  if (wc.chain?.id !== config.chain.id) await switchChain(wagmiConfig, { chainId: config.chain.id });
  const hash = await wc.sendTransaction({ to, value, account: wc.account, chain: config.chain });
  const rc = await publicClient.waitForTransactionReceipt({ hash });
  if (rc.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
  return hash;
}

export function explorerTx(hash: string): string | null {
  const e = config.chain.blockExplorers?.default.url;
  return e ? `${e}/tx/${hash}` : null;
}

export function errMsg(e: unknown): string {
  if (e && typeof e === 'object' && 'shortMessage' in e && typeof (e as { shortMessage: unknown }).shortMessage === 'string') return (e as { shortMessage: string }).shortMessage;
  return e instanceof Error ? e.message.split('\n')[0]! : 'Something went wrong';
}
