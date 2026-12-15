import type { IncomingMessage } from 'node:http';

/** Vercel route `/api/relayer/x` -> `/api/relayer?__path=/x`: restore req.url to `/api/relayer/x`. */
export function withSubPath(req: IncomingMessage): IncomingMessage {
  const u = new URL(req.url ?? '/', 'http://x');
  const sub = u.searchParams.get('__path');
  if (sub !== null) {
    u.searchParams.delete('__path');
    const q = u.searchParams.toString();
    req.url = '/api/relayer' + (sub.startsWith('/') ? sub : '') + (q ? `?${q}` : '');
  }
  return req;
}
