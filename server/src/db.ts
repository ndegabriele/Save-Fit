import { existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * The server's database: one SQLite file on the data volume (DATA_DIR/wodstash.db).
 * Holds accounts, their session tokens and every signed-in account's synced library.
 * SQLite is built into Node (node:sqlite), so there's nothing to install or host.
 */

let file = path.join(path.resolve(process.env.DATA_DIR || './data'), 'wodstash.db');
let db: DatabaseSync | null = null;

/** Tests point the database at a temporary file. */
export function useDatabaseFile(p: string) {
  db?.close();
  db = null;
  file = p;
}

export function databaseFile() {
  return file;
}

/**
 * Before the app was called wodstash the file was savefit.db: move it (with its WAL files) to the
 * new name the first time, so existing accounts and synced libraries carry over.
 */
function adoptOldFile(to: string) {
  const from = path.join(path.dirname(to), 'savefit.db');
  if (path.basename(to) !== 'wodstash.db' || existsSync(to) || !existsSync(from)) return;
  for (const ext of ['', '-wal', '-shm']) if (existsSync(from + ext)) renameSync(from + ext, to + ext);
}

export function database(): DatabaseSync {
  if (db) return db;
  mkdirSync(path.dirname(file), { recursive: true });
  adoptOldFile(file);
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      apple_sub TEXT,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS accounts_apple ON accounts(apple_sub);
    CREATE TABLE IF NOT EXISTS tokens (
      hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tokens_account ON tokens(account_id);
    CREATE TABLE IF NOT EXISTS sync_items (
      account_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT,
      modified_at INTEGER NOT NULL,
      rev INTEGER NOT NULL,
      PRIMARY KEY (account_id, kind, id)
    );
    CREATE INDEX IF NOT EXISTS sync_items_rev ON sync_items(account_id, rev);
    CREATE TABLE IF NOT EXISTS counters (
      name TEXT PRIMARY KEY,
      value INTEGER NOT NULL
    );
  `);
  return db;
}

/** Runs fn in one transaction (all or nothing). node:sqlite is synchronous, so nothing else runs in between. */
export function transaction<T>(fn: (db: DatabaseSync) => T): T {
  const d = database();
  d.exec('BEGIN IMMEDIATE');
  try {
    const out = fn(d);
    d.exec('COMMIT');
    return out;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}
