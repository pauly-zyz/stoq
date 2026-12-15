export type Hex = `0x${string}`;
export type BytesLike = Uint8Array | Hex;

const HEX = '0123456789abcdef';

export function toHex(b: Uint8Array): Hex {
  let s = '0x';
  for (let i = 0; i < b.length; i++) s += HEX[b[i]! >> 4]! + HEX[b[i]! & 15]!;
  return s as Hex;
}

export function fromHex(h: string): Uint8Array {
  if (typeof h !== 'string' || !/^0x([0-9a-fA-F]{2})*$/.test(h)) {
    throw new Error('invalid hex string');
  }
  const out = new Uint8Array((h.length - 2) / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(2 + 2 * i, 4 + 2 * i), 16);
  return out;
}

/** Accepts Uint8Array or 0x-hex; optionally enforces a length. Always returns a copy. */
export function toBytes(x: BytesLike, len?: number, name = 'value'): Uint8Array {
  const b = typeof x === 'string' ? fromHex(x) : Uint8Array.from(x);
  if (len !== undefined && b.length !== len) {
    throw new Error(`${name}: expected ${len} bytes, got ${b.length}`);
  }
  return b;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

export function assertU32(x: number, name: string): void {
  if (!Number.isInteger(x) || x < 0 || x > 0xffffffff) throw new Error(`${name}: not a uint32`);
}

export function writeU32(buf: Uint8Array, off: number, x: number): void {
  buf[off] = (x >>> 24) & 0xff;
  buf[off + 1] = (x >>> 16) & 0xff;
  buf[off + 2] = (x >>> 8) & 0xff;
  buf[off + 3] = x & 0xff;
}

export function u32(x: number): Uint8Array {
  assertU32(x, 'u32');
  const b = new Uint8Array(4);
  writeU32(b, 0, x);
  return b;
}

/** uint256 big-endian, 32 bytes. */
export function u256(x: bigint | number): Uint8Array {
  let v = BigInt(x);
  if (v < 0n || v >= 1n << 256n) throw new Error('u256: out of range');
  const b = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    b[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return b;
}

/** 20-byte address left-padded to 32 bytes (abi.encode of `address`). */
export function addressWord(addr: string): Uint8Array {
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) throw new Error(`invalid address: ${addr}`);
  const out = new Uint8Array(32);
  out.set(fromHex(addr), 12);
  return out;
}

export function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/** Best-effort zeroization of secret buffers. */
export function wipe(...arrs: (Uint8Array | undefined)[]): void {
  for (const a of arrs) a?.fill(0);
}
