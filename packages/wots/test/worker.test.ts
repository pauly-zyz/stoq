import { describe, expect, it } from 'vitest';
import { createWorkerHandler, verify, type WorkerResponse, buildWithdrawMessage, toHex, ZERO_ADDRESS } from '../src/index.js';
import { TEST_MNEMONIC, testSigner } from './helpers.js';

describe('worker protocol', () => {
  it('unlock → keygen (with progress) → sign → lock', async () => {
    const out: WorkerResponse[] = [];
    const handle = createWorkerHandler((r) => out.push(r));
    const ctx = { chainId: 31337n, vaultIndex: 0, setIndex: 0 };

    await handle({ id: 1, type: 'keygen', ctx });
    expect(out.pop()).toEqual({ id: 1, type: 'error', message: 'locked' });

    await handle({ id: 2, type: 'unlock', mnemonic: TEST_MNEMONIC });
    expect(out.pop()).toEqual({ id: 2, type: 'unlocked' });

    await handle({ id: 3, type: 'keygen', ctx });
    const ks = out.pop()!;
    expect(ks.type).toBe('keyset');
    if (ks.type !== 'keyset') throw new Error();
    expect(ks.root).toBe(toHex(testSigner().root));
    expect(ks.leaves).toHaveLength(1024);
    const progress = out.filter((r) => r.type === 'progress');
    expect(progress.at(-1)).toEqual({ id: 3, type: 'progress', done: 1024, total: 1024 });

    const msg = buildWithdrawMessage({ chainId: 31337n, vault: '0x5615dEB798BB3E4dFa0139dFa1b3D433Cc23b72f', nonce: 0n }, {
      token: ZERO_ADDRESS, to: '0x000000000000000000000000000000000000dEaD', amount: 1n, relayer: ZERO_ADDRESS, relayerFee: 0n, deadline: 1n,
    });
    await handle({ id: 4, type: 'sign', ctx, leafIndex: 9, message: toHex(msg) });
    const sig = out.pop()!;
    if (sig.type !== 'signature') throw new Error(JSON.stringify(sig));
    expect(verify({ root: ks.root, pubSeed: ks.pubSeed }, msg, sig.signature)).toBe(true);

    await handle({ id: 5, type: 'lock' });
    expect(out.pop()).toEqual({ id: 5, type: 'locked' });
    await handle({ id: 6, type: 'sign', ctx, leafIndex: 10, message: toHex(msg) });
    expect(out.pop()).toEqual({ id: 6, type: 'error', message: 'locked' });

    // Nothing posted to the UI thread ever contains the mnemonic.
    expect(JSON.stringify(out, (_, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain('abandon');
  });

  it('invalid mnemonic error does not echo it', async () => {
    const out: WorkerResponse[] = [];
    await createWorkerHandler((r) => out.push(r))({ id: 1, type: 'unlock', mnemonic: 'abandon abandon secretword' });
    expect(out[0]).toEqual({ id: 1, type: 'error', message: 'invalid mnemonic' });
  });
});
