import { describe, expect, it } from 'vitest';
import { BEACON_SLOT, ROBINHOOD_STOCK_BEACON, buildStockList, verifyStockAddresses, type RhAsset, type RhQuote } from '../src/stocks.js';
import type { Address, Hex } from 'viem';

const TSLA = '0x322F0929c4625eD5bAd873c95208D54E1c003b2d';
const FAKE = '0x1111111111111111111111111111111111111111';

const assets: RhAsset[] = [
  { tokenSymbol: 'TSLA', tokenName: 'Tesla • Robinhood Token', deployments: [{ contractAddress: TSLA, chainId: 4663 }], currentMultiplier: '1.050000000000000000', status: 'ASSET_STATUS_ACTIVE' },
  { tokenSymbol: 'EVIL', tokenName: 'Evil • Robinhood Token', deployments: [{ contractAddress: FAKE, chainId: 4663 }], currentMultiplier: '1', status: 'ASSET_STATUS_ACTIVE' },
  { tokenSymbol: 'OLD', tokenName: 'Old', deployments: [{ contractAddress: TSLA, chainId: 4663 }], currentMultiplier: '1', status: 'ASSET_STATUS_INACTIVE' },
  { tokenSymbol: 'OTHER', tokenName: 'Other chain', deployments: [{ contractAddress: TSLA, chainId: 1 }], currentMultiplier: '1', status: 'ASSET_STATUS_ACTIVE' },
];
const quotes: RhQuote[] = [{ tokenSymbol: 'TSLA', bid: '100', ask: '102', isTradingHalt: false, generatedAt: '2026-12-16T00:00:00Z' }];

describe('stock list', () => {
  it('keeps only active, on-chain-verified tokens for this chain and prices one token with the multiplier', () => {
    const list = buildStockList(assets, quotes, 4663, new Set([TSLA.toLowerCase()]));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ symbol: 'TSLA', name: 'Tesla', address: TSLA, price: '106.050000', halted: false });
  });

  it('verifies the ERC-1967 beacon on-chain and rejects look-alikes', async () => {
    const beaconWord = ('0x' + ROBINHOOD_STOCK_BEACON.slice(2).toLowerCase().padStart(64, '0')) as Hex;
    const client = {
      async getStorageAt({ address, slot }: { address: Address; slot: Hex }) {
        expect(slot).toBe(BEACON_SLOT);
        return address === TSLA ? beaconWord : ('0x' + '0'.repeat(64)) as Hex;
      },
    };
    const { ok, bad } = await verifyStockAddresses(client, [TSLA, FAKE]);
    expect([...ok]).toEqual([TSLA.toLowerCase()]);
    expect([...bad]).toEqual([FAKE.toLowerCase()]);
  });

  it('treats a failed read as unknown, never as fake', async () => {
    let calls = 0;
    const flaky = { async getStorageAt(): Promise<Hex> { calls++; throw new Error('429'); } };
    const { ok, bad } = await verifyStockAddresses(flaky, [TSLA]);
    expect(ok.size + bad.size).toBe(0);
    expect(calls).toBe(3);
  });
});
