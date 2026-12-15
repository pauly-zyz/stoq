import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS vaults (
      address TEXT PRIMARY KEY, root TEXT NOT NULL, pub_seed TEXT NOT NULL,
      block INTEGER NOT NULL, tx TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS events (
      vault TEXT NOT NULL, block INTEGER NOT NULL, tx TEXT NOT NULL, log_index INTEGER NOT NULL,
      kind TEXT NOT NULL, data TEXT NOT NULL, timestamp INTEGER,
      PRIMARY KEY (tx, log_index)
    );
    CREATE INDEX IF NOT EXISTS events_vault ON events (vault, block);
    CREATE TABLE IF NOT EXISTS burned_leaves (
      vault TEXT NOT NULL, key_set_index INTEGER NOT NULL, leaf INTEGER NOT NULL,
      tx TEXT NOT NULL, block INTEGER NOT NULL, reverted INTEGER NOT NULL,
      PRIMARY KEY (vault, key_set_index, leaf, tx)
    );
  `);
  return db;
}

export function getCursor(db: Db, fallback: bigint): bigint {
  const r = db.prepare('SELECT value FROM meta WHERE key = ?').get('cursor') as { value: string } | undefined;
  return r ? BigInt(r.value) : fallback;
}

export function setCursor(db: Db, b: bigint): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('cursor', b.toString());
}
