/**
 * Web Worker entry. Usage (web):
 *   new Worker(new URL('@stoq/wots/worker', import.meta.url), { type: 'module' })
 */
import { createWorkerHandler, type WorkerRequest } from './worker-protocol.js';

declare const self: {
  postMessage(m: unknown): void;
  onmessage: ((e: { data: WorkerRequest }) => void) | null;
};

const handle = createWorkerHandler((r) => self.postMessage(r));
self.onmessage = (e) => {
  void handle(e.data);
};
