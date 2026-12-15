import { decodeEventLog, decodeFunctionData, getAddress, type Address, type Hex, type PublicClient } from 'viem';
import { stoqVaultAbi, stoqVaultFactoryAbi } from '@stoq/abi';
import { type Db, getCursor, setCursor } from './db.js';

const SIGNED_FUNCTIONS = new Set([
  'withdraw', 'rotateRoot', 'setDelay', 'setThreshold', 'queueWithdraw', 'queueRotate', 'queueSetDelay', 'queueSetThreshold', 'cancel',
]);

export interface SyncOptions {
  factory: Address;
  startBlock: bigint;
  batch?: bigint;
  scanCalldata?: boolean;
}

function json(v: unknown): string {
  return JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x));
}

function keySetIndexAt(db: Db, vault: string, block: bigint): number {
  const r = db.prepare("SELECT COUNT(*) AS n FROM events WHERE vault = ? AND kind = 'Rotated' AND block < ?").get(vault, Number(block)) as { n: number };
  return r.n;
}

/** Index one batch of blocks. Returns the new cursor (last indexed block). */
export async function syncOnce(client: PublicClient, db: Db, o: SyncOptions): Promise<bigint> {
  const head = await client.getBlockNumber();
  const from = getCursor(db, o.startBlock - 1n) + 1n;
  if (from > head) return from - 1n;
  const to = from + (o.batch ?? 2000n) - 1n < head ? from + (o.batch ?? 2000n) - 1n : head;

  // 1. new vaults
  const created = await client.getContractEvents({ address: o.factory, abi: stoqVaultFactoryAbi, eventName: 'VaultCreated', fromBlock: from, toBlock: to });
  const insVault = db.prepare('INSERT OR IGNORE INTO vaults (address, root, pub_seed, block, tx) VALUES (?, ?, ?, ?, ?)');
  for (const l of created) {
    const a = l.args as { vault: Address; root: Hex; pubSeed: Hex };
    insVault.run(getAddress(a.vault), a.root, a.pubSeed, Number(l.blockNumber), l.transactionHash);
  }

  const vaults = (db.prepare('SELECT address FROM vaults').all() as { address: string }[]).map((r) => r.address as Address);
  const vaultSet = new Set(vaults.map((v) => v.toLowerCase()));

  // 2. vault events
  const insEv = db.prepare('INSERT OR IGNORE INTO events (vault, block, tx, log_index, kind, data, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const blockTs = new Map<bigint, number>();
  const ts = async (b: bigint) => {
    if (!blockTs.has(b)) blockTs.set(b, Number((await client.getBlock({ blockNumber: b })).timestamp));
    return blockTs.get(b)!;
  };
  for (let i = 0; i < vaults.length; i += 500) {
    const logs = await client.getLogs({ address: vaults.slice(i, i + 500), fromBlock: from, toBlock: to });
    for (const l of logs) {
      try {
        const ev = decodeEventLog({ abi: stoqVaultAbi, data: l.data, topics: l.topics });
        insEv.run(getAddress(l.address), Number(l.blockNumber), l.transactionHash!, l.logIndex!, ev.eventName, json(ev.args), await ts(l.blockNumber!));
      } catch {
        /* not a vault event */
      }
    }
  }

  // 3. leaves revealed in calldata (including reverted transactions) — SPEC §12
  if (o.scanCalldata !== false && vaultSet.size > 0) {
    const insLeaf = db.prepare('INSERT OR IGNORE INTO burned_leaves (vault, key_set_index, leaf, tx, block, reverted) VALUES (?, ?, ?, ?, ?, ?)');
    for (let b = from; b <= to; b++) {
      const block = await client.getBlock({ blockNumber: b, includeTransactions: true });
      for (const tx of block.transactions) {
        if (!tx.to || !vaultSet.has(tx.to.toLowerCase())) continue;
        let decoded;
        try {
          decoded = decodeFunctionData({ abi: stoqVaultAbi, data: tx.input });
        } catch {
          continue;
        }
        if (!SIGNED_FUNCTIONS.has(decoded.functionName)) continue;
        const sig = (decoded.args as readonly unknown[]).at(-1) as Hex;
        if (typeof sig !== 'string' || sig.length < 10) continue;
        const leaf = parseInt(sig.slice(2, 10), 16);
        const rc = await client.getTransactionReceipt({ hash: tx.hash });
        const vault = getAddress(tx.to);
        insLeaf.run(vault, keySetIndexAt(db, vault, b), leaf, tx.hash, Number(b), rc.status === 'reverted' ? 1 : 0);
      }
    }
  }

  setCursor(db, to);
  return to;
}
