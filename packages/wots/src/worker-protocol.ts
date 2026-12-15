/**
 * Message protocol for running the library inside a Web Worker so that the
 * 1024-key generation never blocks the UI thread. The mnemonic is sent to the
 * worker once ("unlock"); afterwards only public data and signatures leave it.
 */
import { createSigner, type Signer } from './keyset.js';
import { encodeSignature } from './signature.js';
import { deriveKeySetSeeds, masterSeedFromMnemonic, type KeySetContext } from './seed.js';
import { sign } from './keyset.js';
import { fromHex, type Hex, toHex, wipe } from './bytes.js';

export type WorkerRequest =
  | { id: number; type: 'unlock'; mnemonic: string }
  | { id: number; type: 'keygen'; ctx: KeySetContext; cachedLeaves?: Hex[] }
  | { id: number; type: 'sign'; ctx: KeySetContext; leafIndex: number; message: Hex }
  | { id: number; type: 'lock' };

export type WorkerResponse =
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'unlocked' }
  | { id: number; type: 'keyset'; root: Hex; pubSeed: Hex; leaves: Hex[] }
  | { id: number; type: 'signature'; leafIndex: number; signature: Hex }
  | { id: number; type: 'locked' }
  | { id: number; type: 'error'; message: string };

function ctxKey(c: KeySetContext): string {
  return `${BigInt(c.chainId)}:${c.vaultIndex}:${c.setIndex}`;
}

/** Transport-agnostic handler; `post` delivers responses to the UI thread. */
export function createWorkerHandler(post: (r: WorkerResponse) => void) {
  let masterSeed: Uint8Array | null = null;
  const signers = new Map<string, Signer>();

  function signerFor(ctx: KeySetContext, id: number, cachedLeaves?: Hex[]): Signer {
    const key = ctxKey(ctx);
    let s = signers.get(key);
    if (!s) {
      if (!masterSeed) throw new Error('locked');
      const seeds = deriveKeySetSeeds(masterSeed, ctx);
      s = createSigner(seeds, {
        cachedLeaves: cachedLeaves?.map((h) => fromHex(h)),
        onProgress: (done, total) => post({ id, type: 'progress', done, total }),
      });
      wipe(seeds.skSeed);
      signers.set(key, s);
    }
    return s;
  }

  function lock(): void {
    wipe(masterSeed ?? undefined);
    masterSeed = null;
    for (const s of signers.values()) wipe(s.skSeed);
    signers.clear();
  }

  return async function handle(req: WorkerRequest): Promise<void> {
    try {
      switch (req.type) {
        case 'unlock':
          lock();
          masterSeed = await masterSeedFromMnemonic(req.mnemonic);
          post({ id: req.id, type: 'unlocked' });
          return;
        case 'keygen': {
          const s = signerFor(req.ctx, req.id, req.cachedLeaves);
          post({ id: req.id, type: 'keyset', root: toHex(s.root), pubSeed: toHex(s.pubSeed), leaves: s.tree[0]!.map(toHex) });
          return;
        }
        case 'sign': {
          const s = signerFor(req.ctx, req.id);
          const sig = encodeSignature(sign(s, req.leafIndex, req.message));
          post({ id: req.id, type: 'signature', leafIndex: req.leafIndex, signature: toHex(sig) });
          return;
        }
        case 'lock':
          lock();
          post({ id: req.id, type: 'locked' });
          return;
      }
    } catch (e) {
      // Error messages from this library never contain secret material.
      post({ id: req.id, type: 'error', message: e instanceof Error ? e.message : 'unknown error' });
    }
  };
}
