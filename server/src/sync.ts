import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { database, transaction } from './db.ts';

/**
 * Cloud sync of a signed-in account's library: workouts (with favourites, edits and trims), calendar
 * plans and workout history. Each record is stored whole, as the app's JSON, under its id.
 *
 * - Every change gets the next revision number. A phone asks for everything after the last revision it
 *   saw, so it only downloads what changed.
 * - Conflicts: the change made last wins (the phone's clock when the change was made). A delete is a
 *   change too (a "tombstone" with no data), so a workout deleted on one phone goes on the others.
 * - Pictures kept on a phone (a streamed post's cover, the coach's picture, move stills) are uploaded
 *   to a private per-account folder so the other phones can show them. They are never served to
 *   anyone but the account, and the post's video itself is never stored.
 */

export const KINDS = ['workout', 'plan', 'session'] as const;
export type Kind = (typeof KINDS)[number];

export interface Change {
  kind: Kind;
  id: string;
  /** The record, or null for a delete. */
  data: unknown | null;
  /** When the change was made (ms, the phone's clock). */
  modifiedAt: number;
}

export interface StoredChange extends Change {
  rev: number;
}

/** A workout's JSON is a few KB; this leaves plenty of room for long ones. */
export const MAX_RECORD_BYTES = 256 * 1024;
export const MAX_CHANGES_PER_PUSH = 500;
export const PAGE = 500;
/** Records an account may keep (live ones and deletes). */
export const MAX_RECORDS = 50_000;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_FILES_BYTES = 500 * 1024 * 1024;
/** A phone's clock may run ahead; a change from further ahead than this is treated as made now. */
const CLOCK_SKEW_MS = 5 * 60_000;

export class SyncError extends Error {
  status: 400 | 413;
  constructor(message: string, status: 400 | 413 = 400) {
    super(message);
    this.status = status;
  }
}

function nextRev(): number {
  const row = database()
    .prepare("INSERT INTO counters (name, value) VALUES ('sync_rev', 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value")
    .get() as { value: number };
  return row.value;
}

const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** Checks a pushed batch; throws SyncError on anything malformed. */
export function parseChanges(body: unknown): Change[] {
  const list = (body as { changes?: unknown })?.changes;
  if (!Array.isArray(list)) throw new SyncError('Send a list of changes.');
  if (list.length > MAX_CHANGES_PER_PUSH) throw new SyncError(`Send at most ${MAX_CHANGES_PER_PUSH} changes at a time.`, 413);
  return list.map((raw) => {
    const c = raw as Partial<Change>;
    if (!KINDS.includes(c.kind as Kind)) throw new SyncError('Unknown kind of record.');
    if (typeof c.id !== 'string' || !ID.test(c.id)) throw new SyncError('Bad record id.');
    if (typeof c.modifiedAt !== 'number' || !Number.isFinite(c.modifiedAt) || c.modifiedAt <= 0) throw new SyncError('Bad change time.');
    const data = c.data ?? null;
    if (data !== null && (typeof data !== 'object' || Array.isArray(data))) throw new SyncError('A record must be an object.');
    if (data !== null && (data as { id?: unknown }).id !== c.id) throw new SyncError('A record’s id must match.');
    return { kind: c.kind as Kind, id: c.id, data, modifiedAt: Math.round(c.modifiedAt) };
  });
}

/**
 * Saves a phone's changes. A change older than what's stored is not applied; the stored version
 * comes back in `newer` so the phone takes it instead.
 */
export function pushChanges(accountId: string, changes: Change[], now = Date.now()): { applied: number; newer: StoredChange[] } {
  const newer: StoredChange[] = [];
  let applied = 0;
  transaction((db) => {
    const get = db.prepare('SELECT data, modified_at, rev FROM sync_items WHERE account_id = ? AND kind = ? AND id = ?');
    const put = db.prepare(
      'INSERT INTO sync_items (account_id, kind, id, data, modified_at, rev) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(account_id, kind, id) DO UPDATE SET data = excluded.data, modified_at = excluded.modified_at, rev = excluded.rev',
    );
    let count = (db.prepare('SELECT COUNT(*) AS n FROM sync_items WHERE account_id = ?').get(accountId) as { n: number }).n;
    for (const c of changes) {
      const json = c.data === null ? null : JSON.stringify(c.data);
      if (json && Buffer.byteLength(json) > MAX_RECORD_BYTES) throw new SyncError('One of the workouts is too big to sync.', 413);
      const at = Math.min(c.modifiedAt, now + CLOCK_SKEW_MS);
      const have = get.get(accountId, c.kind, c.id) as { data: string | null; modified_at: number; rev: number } | undefined;
      if (have && have.modified_at > at) {
        newer.push({ kind: c.kind, id: c.id, data: have.data === null ? null : JSON.parse(have.data), modifiedAt: have.modified_at, rev: have.rev });
        continue;
      }
      // The same thing again (a retried push): nothing to tell the other phones.
      if (have && have.data === json) continue;
      if (!have && ++count > MAX_RECORDS) throw new SyncError('Your library is too big to sync.', 413);
      put.run(accountId, c.kind, c.id, json, at, nextRev());
      applied++;
    }
  });
  return { applied, newer };
}

/** Everything that changed after revision `since`, oldest first, a page at a time. */
export function pullChanges(accountId: string, since: number, limit = PAGE): { changes: StoredChange[]; cursor: number; more: boolean } {
  const rows = database()
    .prepare('SELECT kind, id, data, modified_at, rev FROM sync_items WHERE account_id = ? AND rev > ? ORDER BY rev LIMIT ?')
    .all(accountId, since, limit + 1) as { kind: Kind; id: string; data: string | null; modified_at: number; rev: number }[];
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  const changes = page.map((r) => ({ kind: r.kind, id: r.id, data: r.data === null ? null : JSON.parse(r.data), modifiedAt: r.modified_at, rev: r.rev }));
  const cursor = page.length ? page[page.length - 1]!.rev : Math.max(since, currentRev(accountId));
  return { changes, cursor, more };
}

/** The account's latest revision (0 when nothing is synced). */
function currentRev(accountId: string): number {
  const row = database().prepare('SELECT MAX(rev) AS rev FROM sync_items WHERE account_id = ?').get(accountId) as { rev: number | null };
  return row.rev ?? 0;
}

/** Deleting an account deletes its synced library and pictures. */
export async function deleteLibrary(accountId: string) {
  database().prepare('DELETE FROM sync_items WHERE account_id = ?').run(accountId);
  database().prepare('DELETE FROM counters WHERE name = ?').run(`files:${accountId}`);
  await rm(filesDir(accountId), { recursive: true, force: true });
}

// ---- Pictures kept on the phone ----

const FILE_NAME = /^(covers|avatars|stills)\/[A-Za-z0-9_-]{1,80}\.(jpg|jpeg|png|webp)$/;

export function validFileName(name: string): boolean {
  return FILE_NAME.test(name);
}

function filesDir(accountId: string) {
  return path.join(path.resolve(process.env.DATA_DIR || './data'), 'sync-files', accountId);
}

function filePath(accountId: string, name: string) {
  if (!validFileName(name)) throw new SyncError('Bad file name.');
  return path.join(filesDir(accountId), name);
}

function folderBytes(accountId: string): number {
  const row = database().prepare("SELECT value FROM counters WHERE name = ?").get(`files:${accountId}`) as { value: number } | undefined;
  return row?.value ?? 0;
}

export async function putFile(accountId: string, name: string, bytes: Uint8Array) {
  const p = filePath(accountId, name);
  if (bytes.byteLength > MAX_FILE_BYTES) throw new SyncError('That picture is too big.', 413);
  const before = await stat(p).then((s) => s.size).catch(() => 0);
  if (folderBytes(accountId) - before + bytes.byteLength > MAX_FILES_BYTES) throw new SyncError('Your synced pictures are full.', 413);
  await mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  await writeFile(tmp, bytes);
  await rename(tmp, p);
  database()
    .prepare('INSERT INTO counters (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = MAX(0, value + excluded.value)')
    .run(`files:${accountId}`, bytes.byteLength - before);
}

export async function getFile(accountId: string, name: string): Promise<Buffer | null> {
  return readFile(filePath(accountId, name)).catch(() => null);
}

export async function hasFile(accountId: string, name: string): Promise<boolean> {
  return stat(filePath(accountId, name)).then(() => true, () => false);
}
