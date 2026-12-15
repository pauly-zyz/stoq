import { createServer, type IncomingMessage, type Server } from 'node:http';
import { RateLimiter } from './ratelimit.js';
import { relayWithdraw, RelayError, type RelayerDeps } from './relay.js';

export interface ServerOptions {
  deps: RelayerDeps;
  rateLimitIp: number;
  rateLimitVault: number;
  allowedOrigins: string[];
  /** trust X-Forwarded-For (only behind a known proxy) */
  trustProxy?: boolean;
}

const MAX_BODY = 16 * 1024;

async function readBody(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new RelayError(413, 'body too large');
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RelayError(400, 'invalid JSON');
  }
}

export function createRelayerServer(o: ServerOptions): Server {
  const ipLimiter = new RateLimiter(o.rateLimitIp);
  const vaultLimiter = new RateLimiter(o.rateLimitVault);

  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && o.allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'content-type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    res.setHeader('Content-Type', 'application/json');
    const send = (status: number, body: unknown) => {
      res.statusCode = status;
      res.end(JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
    };
    try {
      if (req.method === 'OPTIONS') return send(204, {});
      const ip = (o.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim() : undefined) || req.socket.remoteAddress || 'unknown';
      if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
      if (req.method === 'GET' && req.url === '/info') {
        return send(200, {
          relayer: o.deps.walletClient.account.address,
          chainId: o.deps.chainId,
          factory: o.deps.factory,
          minFees: Object.fromEntries(o.deps.minFees),
        });
      }
      if (req.method === 'POST' && req.url === '/relay/withdraw') {
        if (!ipLimiter.take(ip)) throw new RelayError(429, 'rate limited');
        const body = await readBody(req);
        const vault = typeof (body as { vault?: unknown })?.vault === 'string' ? String((body as { vault: string }).vault).toLowerCase() : '';
        if (!vaultLimiter.take(vault)) throw new RelayError(429, 'rate limited (vault)');
        const result = await relayWithdraw(o.deps, body);
        return send(200, result);
      }
      throw new RelayError(404, 'not found');
    } catch (e) {
      if (e instanceof RelayError) return send(e.status, { error: e.message });
      // Never echo internals (could include RPC URLs with keys)
      console.error('relayer internal error:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
      return send(500, { error: 'internal error' });
    }
  });
}
