'use client';
import { type Address, type Hex } from 'viem';
import { stoqVaultAbi } from '@stoq/abi';
import {
  buildMessage, DOMAIN, deriveKeySetSeeds, masterSeedFromMnemonic, queuePayload, rotatePayload, setDelayPayload, cancelPayload,
  verify, withdrawPayload, wipe, toHex, type KeySetContext, type WithdrawParams,
} from '@stoq/wots';
import { config } from './config';
import { store } from './storage';
import { leafStatus, readVault } from './vault';
import { writeAndWait } from './tx';
import type { WotsWorker } from './signer';

/** Find (vaultIndex, setIndex) whose pubSeed matches the vault. Main-thread, phrase already typed here. */
export async function detectContext(mnemonic: string, pubSeed: Hex, keySetIndex: number): Promise<KeySetContext | null> {
  const ms = await masterSeedFromMnemonic(mnemonic);
  try {
    for (let vi = 0; vi < 32; vi++) {
      for (const si of [keySetIndex, ...Array.from({ length: keySetIndex + 3 }, (_, i) => i)]) {
        const ctx = { chainId: BigInt(config.chain.id), vaultIndex: vi, setIndex: si };
        const s = deriveKeySetSeeds(ms, ctx);
        const match = toHex(s.pubSeed) === pubSeed.toLowerCase();
        wipe(s.skSeed);
        if (match) return ctx;
      }
    }
    return null;
  } finally {
    wipe(ms);
  }
}

export interface SignedAction {
  tag: keyof typeof DOMAIN;
  payload: Uint8Array;
}

/**
 * Pick the next unburned leaf, burn it locally FIRST (SPEC §12), sign in the worker
 * and verify locally. Returns the packed signature.
 */
export async function signAction(worker: WotsWorker, vault: Address, ctx: KeySetContext, a: SignedAction): Promise<{ sig: Hex; leaf: number }> {
  const s = await readVault(vault);
  if (s.keySetIndex !== ctx.setIndex) throw new Error('Key set changed on-chain; unlock again.');
  const { next } = await leafStatus(vault, s);
  if (next === null) throw new Error('No unused keys left in this key set. You must rotate (this requires one key).');
  store.burn(vault, s.keySetIndex, next);
  const message = buildMessage({ domainTag: DOMAIN[a.tag], chainId: BigInt(config.chain.id), vault, nonce: s.nonce, payload: a.payload });
  const sig = await worker.sign(ctx, next, toHex(message));
  if (!verify({ root: s.root, pubSeed: s.pubSeed }, message, sig)) throw new Error('Local signature check failed — wrong phrase or key set.');
  return { sig, leaf: next };
}

export interface QueuedRecord {
  id: string;
  kind: 'WITHDRAW' | 'ROTATE' | 'SET_DELAY';
  args: string[];
  executeAfter: number;
}

const qKey = (v: string) => `stoq:v1:queue:${v.toLowerCase()}`;
export const queueStore = {
  list(v: string): QueuedRecord[] {
    try {
      return JSON.parse(localStorage.getItem(qKey(v)) ?? '[]');
    } catch {
      return [];
    }
  },
  add(v: string, r: QueuedRecord) {
    localStorage.setItem(qKey(v), JSON.stringify([...queueStore.list(v), r]));
  },
  remove(v: string, id: string) {
    localStorage.setItem(qKey(v), JSON.stringify(queueStore.list(v).filter((x) => x.id !== id)));
  },
};

async function lastQueuedId(vault: Address): Promise<bigint> {
  const { publicClient } = await import('./wagmi');
  return (await publicClient.readContract({ address: vault, abi: stoqVaultAbi, functionName: 'pendingCount' })) - 1n;
}

export async function withdraw(worker: WotsWorker, vault: Address, ctx: KeySetContext, p: WithdrawParams, via: 'wallet' | 'relayer', queued: boolean): Promise<string> {
  const inner = withdrawPayload(p);
  const args = [p.token, p.to, p.amount, p.relayer, p.relayerFee, p.deadline] as const;
  if (queued) {
    const { sig } = await signAction(worker, vault, ctx, { tag: 'QUEUE', payload: queuePayload('WITHDRAW', inner) });
    const h = await writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'queueWithdraw', args: [...args, sig] });
    const s = await readVault(vault);
    const id = await lastQueuedId(vault);
    queueStore.add(vault, { id: id.toString(), kind: 'WITHDRAW', args: args.map(String), executeAfter: Math.floor(Date.now() / 1000) + Number(s.delay) });
    return h;
  }
  const { sig } = await signAction(worker, vault, ctx, { tag: 'WITHDRAW', payload: inner });
  if (via === 'relayer') {
    const r = await fetch(`${config.relayerUrl}/relay/withdraw`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ vault, token: p.token, to: p.to, amount: p.amount.toString(), relayer: p.relayer, relayerFee: p.relayerFee.toString(), deadline: p.deadline.toString(), signature: sig }),
    });
    const j = (await r.json()) as { hash?: string; error?: string };
    if (!r.ok || !j.hash) throw new Error(`Relayer: ${j.error ?? r.status}`);
    return j.hash;
  }
  return writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'withdraw', args: [...args, sig] });
}

export async function rotate(worker: WotsWorker, vault: Address, ctx: KeySetContext, onProgress: (d: number) => void, queued: boolean): Promise<string> {
  const nextCtx = { ...ctx, setIndex: ctx.setIndex + 1 };
  const ks = await worker.keygen(nextCtx, onProgress);
  store.setLeaves(vault, nextCtx.setIndex, ks.leaves);
  const inner = rotatePayload({ newRoot: ks.root, newPubSeed: ks.pubSeed });
  if (queued) {
    const { sig } = await signAction(worker, vault, ctx, { tag: 'QUEUE', payload: queuePayload('ROTATE', inner) });
    const h = await writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'queueRotate', args: [ks.root, ks.pubSeed, sig] });
    const s = await readVault(vault);
    queueStore.add(vault, { id: (await lastQueuedId(vault)).toString(), kind: 'ROTATE', args: [ks.root, ks.pubSeed], executeAfter: Math.floor(Date.now() / 1000) + Number(s.delay) });
    return h;
  }
  const { sig } = await signAction(worker, vault, ctx, { tag: 'ROTATE', payload: inner });
  return writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'rotateRoot', args: [ks.root, ks.pubSeed, sig] });
}

export async function setDelay(worker: WotsWorker, vault: Address, ctx: KeySetContext, seconds: bigint, current: bigint): Promise<string> {
  const inner = setDelayPayload(seconds);
  if (seconds < current) {
    const { sig } = await signAction(worker, vault, ctx, { tag: 'QUEUE', payload: queuePayload('SET_DELAY', inner) });
    const h = await writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'queueSetDelay', args: [seconds, sig] });
    queueStore.add(vault, { id: (await lastQueuedId(vault)).toString(), kind: 'SET_DELAY', args: [seconds.toString()], executeAfter: Math.floor(Date.now() / 1000) + Number(current) });
    return h;
  }
  const { sig } = await signAction(worker, vault, ctx, { tag: 'SET_DELAY', payload: inner });
  return writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'setDelay', args: [seconds, sig] });
}

export async function cancelQueued(worker: WotsWorker, vault: Address, ctx: KeySetContext, id: bigint): Promise<string> {
  const { sig } = await signAction(worker, vault, ctx, { tag: 'CANCEL', payload: cancelPayload(id) });
  const h = await writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'cancel', args: [id, sig] });
  queueStore.remove(vault, id.toString());
  return h;
}

export async function executeQueued(vault: Address, r: QueuedRecord): Promise<string> {
  const id = BigInt(r.id);
  let h: string;
  if (r.kind === 'WITHDRAW') {
    const [token, to, amount, relayer, fee, deadline] = r.args as [Address, Address, string, Address, string, string];
    h = await writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'executeWithdraw', args: [id, token, to, BigInt(amount), relayer, BigInt(fee), BigInt(deadline)] });
  } else if (r.kind === 'ROTATE') {
    h = await writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'executeRotate', args: [id, r.args[0], r.args[1]] });
  } else {
    h = await writeAndWait({ address: vault, abi: stoqVaultAbi as never, functionName: 'executeSetDelay', args: [id, BigInt(r.args[0]!)] });
  }
  queueStore.remove(vault, r.id);
  return h;
}
