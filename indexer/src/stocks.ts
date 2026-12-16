// Tokenized stocks: the official Robinhood list, prices, and an on-chain authenticity check.
//
// Sources (docs.robinhood.com/chain/stock-token-apis):
//   GET https://api.robinhood.com/rhj/assets  -> symbols, per-chain addresses, currentMultiplier
//   GET https://api.robinhood.com/rhj/prices  -> raw underlying bid/ask (NOT multiplier-adjusted)
//
// The API alone is not trusted with addresses: every token must also be an ERC-1967 beacon proxy
// whose beacon is Robinhood's stock-token beacon/registry on chain 4663. A compromised or spoofed
// API response therefore cannot put a look-alike token in front of users.
import { getAddress, isAddress, type Address, type Hex } from 'viem';

export const ROBINHOOD_STOCK_BEACON = '0xe10b6f6B275de231345c20D14Ab812db62151b00' as Address;
// ERC-1967 beacon slot: bytes32(uint256(keccak256('eip1967.proxy.beacon')) - 1)
export const BEACON_SLOT = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50' as Hex;

export interface RhAsset {
  tokenSymbol: string;
  tokenName: string;
  deployments: { contractAddress: string; chainId: number }[];
  currentMultiplier: string;
  pendingMultiplier?: string;
  status: string;
}
export interface RhQuote {
  tokenSymbol: string;
  bid: string;
  ask: string;
  isTradingHalt: boolean;
  generatedAt: string;
}
export interface Stock {
  symbol: string;
  name: string;
  address: Address;
  decimals: 18;
  /** shares per token, 18-dp decimal string */
  multiplier: string;
  /** USD value of ONE token = mid(bid, ask) * multiplier; null when no quote */
  price: string | null;
  halted: boolean;
  quotedAt: string | null;
}

/** Decimal-string multiply, rounded to 6 dp (display only). */
function mulDec(a: string, b: string): string {
  const n = Number(a) * Number(b);
  return Number.isFinite(n) ? n.toFixed(6) : '0';
}

export function buildStockList(assets: RhAsset[], quotes: RhQuote[], chainId: number, verified: Set<string>): Stock[] {
  const q = new Map(quotes.map((x) => [x.tokenSymbol, x]));
  const out: Stock[] = [];
  for (const a of assets) {
    if (a.status !== 'ASSET_STATUS_ACTIVE') continue;
    const dep = a.deployments.find((d) => d.chainId === chainId && isAddress(d.contractAddress));
    if (!dep) continue;
    const address = getAddress(dep.contractAddress);
    if (!verified.has(address.toLowerCase())) continue;
    const quote = q.get(a.tokenSymbol);
    const bid = Number(quote?.bid ?? 'NaN');
    const ask = Number(quote?.ask ?? 'NaN');
    const mid = bid > 0 && ask > 0 ? ((bid + ask) / 2).toString() : null;
    out.push({
      symbol: a.tokenSymbol,
      name: a.tokenName.replace(/\s*•\s*Robinhood Token$/, ''),
      address,
      decimals: 18,
      multiplier: a.currentMultiplier || '1',
      price: mid ? mulDec(mid, a.currentMultiplier || '1') : null,
      halted: quote?.isTradingHalt ?? false,
      quotedAt: quote?.generatedAt ?? null,
    });
  }
  return out.sort((x, y) => x.symbol.localeCompare(y.symbol));
}

export interface StorageReader {
  getStorageAt(args: { address: Address; slot: Hex }): Promise<Hex | undefined>;
}

/**
 * Checks each address's ERC-1967 beacon slot. `ok`: beacon is Robinhood's stock beacon. `bad`: the slot was
 * read and holds something else (a definite mismatch). Addresses whose read failed are in neither set, so a
 * transient RPC error never marks a genuine token as fake. Reads go in chunks to stay under RPC rate limits.
 */
export async function verifyStockAddresses(
  client: StorageReader,
  addresses: Address[],
  beacon: Address = ROBINHOOD_STOCK_BEACON,
  chunk = 40,
): Promise<{ ok: Set<string>; bad: Set<string> }> {
  const want = beacon.toLowerCase().slice(2).padStart(64, '0');
  const ok = new Set<string>();
  const bad = new Set<string>();
  for (let i = 0; i < addresses.length; i += chunk) {
    const part = addresses.slice(i, i + chunk);
    const res = await Promise.all(
      part.map(async (address) => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            return await client.getStorageAt({ address, slot: BEACON_SLOT });
          } catch {
            await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
          }
        }
        return null; // unknown
      }),
    );
    res.forEach((v, k) => {
      if (v === null) return;
      const a = part[k]!.toLowerCase();
      if ((v ?? '0x').toLowerCase().slice(2).padStart(64, '0') === want) ok.add(a);
      else bad.add(a);
    });
  }
  return { ok, bad };
}
