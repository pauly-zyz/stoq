'use client';
import type { Hex, KeySetContext, WorkerRequest, WorkerResponse } from '@stoq/wots';
import { WORKER_VERSION } from './workerVersion';

type Pending = { resolve: (r: WorkerResponse) => void; reject: (e: Error) => void; onProgress?: (d: number, t: number) => void };

/** Promise wrapper around the WOTS+ Web Worker. One instance per page session. */
export class WotsWorker {
  private w: Worker;
  private id = 0;
  private pending = new Map<number, Pending>();

  constructor() {
    this.w = new Worker(`/wots-worker.js?v=${WORKER_VERSION}`, { type: 'module' });
    this.w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const r = e.data;
      const p = this.pending.get(r.id);
      if (!p) return;
      if (r.type === 'progress') return p.onProgress?.(r.done, r.total);
      this.pending.delete(r.id);
      if (r.type === 'error') p.reject(new Error(r.message));
      else p.resolve(r);
    };
  }

  private call(req: Omit<WorkerRequest, 'id'>, onProgress?: (d: number, t: number) => void): Promise<WorkerResponse> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      this.w.postMessage({ ...req, id } as WorkerRequest);
    });
  }

  async unlock(mnemonic: string): Promise<void> {
    await this.call({ type: 'unlock', mnemonic } as Omit<WorkerRequest, 'id'>);
  }

  async keygen(ctx: KeySetContext, onProgress?: (d: number, t: number) => void, cachedLeaves?: Hex[]) {
    const r = await this.call({ type: 'keygen', ctx, cachedLeaves } as Omit<WorkerRequest, 'id'>, onProgress);
    if (r.type !== 'keyset') throw new Error('unexpected worker response');
    return r;
  }

  async sign(ctx: KeySetContext, leafIndex: number, message: Hex): Promise<Hex> {
    const r = await this.call({ type: 'sign', ctx, leafIndex, message } as Omit<WorkerRequest, 'id'>);
    if (r.type !== 'signature') throw new Error('unexpected worker response');
    return r.signature;
  }

  async lock(): Promise<void> {
    await this.call({ type: 'lock' } as Omit<WorkerRequest, 'id'>);
  }

  terminate(): void {
    this.w.terminate();
  }
}
