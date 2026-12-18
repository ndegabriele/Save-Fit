import type { Plan } from './plan';
import type { Session, Workout } from './types';

/**
 * The thinking part of cloud sync, kept free of React Native so it can be tested on its own
 * (lib/cloud-sync.tsx does the talking to the server and the phone's files).
 *
 * How it works: the app remembers a fingerprint of every record as it was last synced. A record whose
 * fingerprint changed is sent; a fingerprint with no record any more is sent as a delete. Records
 * from the server replace the phone's copy, unless the phone changed that record while the request
 * was out (then the phone's newer change is sent on the next round and wins there).
 */

export type Kind = 'workout' | 'plan' | 'session';

export interface Change {
  kind: Kind;
  id: string;
  data: Record<string, unknown> | null;
  modifiedAt: number;
}

export interface Library {
  workouts: Workout[];
  plans: Plan[];
  sessions: Session[];
}

export interface SyncState {
  /** The last server revision this phone has. */
  cursor: number;
  /** Fingerprint of each record (`kind:id`) as last synced. */
  hashes: Record<string, string>;
  /** Pictures kept on this phone that are already on the server. */
  uploaded: string[];
  /** Pictures the server refused (too big, storage full): not tried again until Sync now, and shown as waiting. */
  rejected?: string[];
  /** The first sync with this account has finished (its library and the phone's were merged). */
  merged: boolean;
  /**
   * Changes not on the server yet: their fingerprint (GONE for a delete) and when the phone first saw
   * them. A change made offline keeps that time, so it doesn't beat a later change made on another phone.
   */
  dirty?: Record<string, [string, number]>;
}

export const GONE = '-';

export const emptyState = (): SyncState => ({ cursor: 0, hashes: {}, uploaded: [], merged: false, dirty: {} });

/** Drops the waiting changes that the server now has (or that were overtaken). */
export function settledDirty(dirty: SyncState['dirty'], hashes: Record<string, string>): Record<string, [string, number]> {
  const out: Record<string, [string, number]> = {};
  for (const [k, v] of Object.entries(dirty ?? {})) if (v[0] !== (hashes[k] ?? GONE)) out[k] = v;
  return out;
}

export const keyOf = (kind: Kind, id: string) => `${kind}:${id}`;

/**
 * What of a workout is synced. A workout still being imported stays on its phone until it's ready
 * (its import runs there). The import's job and the stream addresses found on this phone are left out.
 */
export function syncedWorkout(w: Workout): Record<string, unknown> | null {
  if (w.status === 'processing') return null;
  const { jobId: _job, jobStage: _stage, ...rest } = w;
  return rest as unknown as Record<string, unknown>;
}

/** A short fingerprint of a record (FNV-1a over its JSON, two seeds so a clash is practically impossible). */
export function fingerprint(value: unknown): string {
  const s = JSON.stringify(value);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** Every record of the library as it's synced, by key. `held`: on the phone but not synced yet (an import running). */
export function recordsOf(lib: Library): { records: Map<string, Change['data'] & {}>; held: Set<string>; kinds: Map<string, Kind> } {
  const records = new Map<string, Record<string, unknown>>();
  const held = new Set<string>();
  const kinds = new Map<string, Kind>();
  for (const w of lib.workouts) {
    const k = keyOf('workout', w.id);
    const data = syncedWorkout(w);
    if (data) records.set(k, data);
    else held.add(k);
    kinds.set(k, 'workout');
  }
  for (const p of lib.plans) {
    records.set(keyOf('plan', p.id), p as unknown as Record<string, unknown>);
    kinds.set(keyOf('plan', p.id), 'plan');
  }
  for (const s of lib.sessions) {
    records.set(keyOf('session', s.id), s as unknown as Record<string, unknown>);
    kinds.set(keyOf('session', s.id), 'session');
  }
  return { records, held, kinds };
}

const split = (key: string): [Kind, string] => {
  const i = key.indexOf(':');
  return [key.slice(0, i) as Kind, key.slice(i + 1)];
};

/** What changed on this phone since the last sync: edits, new records and deletes. */
export function localChanges(
  lib: Library,
  state: SyncState,
  now: number,
): { changes: Change[]; hashes: Record<string, string>; dirty: Record<string, [string, number]> } {
  const { records, held } = recordsOf(lib);
  const changes: Change[] = [];
  const hashes: Record<string, string> = {};
  const dirty: Record<string, [string, number]> = {};
  /** When this version was first seen (kept across failed rounds). */
  const since = (key: string, h: string) => {
    const seen = state.dirty?.[key];
    const at = seen && seen[0] === h ? seen[1] : now;
    dirty[key] = [h, at];
    return at;
  };
  for (const [key, data] of records) {
    const h = fingerprint(data);
    hashes[key] = h;
    if (state.hashes[key] !== h) {
      const [kind, id] = split(key);
      changes.push({ kind, id, data, modifiedAt: since(key, h) });
    }
  }
  for (const key of Object.keys(state.hashes)) {
    if (records.has(key)) continue;
    // A synced workout being imported again (Try again) isn't deleted elsewhere meanwhile.
    if (held.has(key)) {
      hashes[key] = state.hashes[key]!;
      continue;
    }
    const [kind, id] = split(key);
    changes.push({ kind, id, data: null, modifiedAt: since(key, GONE) });
  }
  return { changes, hashes, dirty };
}

/** Newest first by a time, keeping the phone's order otherwise. */
function insertByTime<T>(list: T[], item: T, time: (t: T) => number): T[] {
  const at = list.findIndex((x) => time(x) < time(item));
  return at < 0 ? [...list, item] : [...list.slice(0, at), item, ...list.slice(at)];
}

/**
 * Puts the server's changes into the library.
 *
 * `expected`: the fingerprints the phone had when it sent its own changes. A record that differs from
 * that now was changed on the phone while the request was out, so the phone's version is kept (and sent
 * next). On the first sync with an account there's nothing expected: the account's library wins, and
 * the phone's own records that the account doesn't have are sent afterwards.
 */
export function applyRemote(
  lib: Library,
  remote: Change[],
  expected: Record<string, string>,
  opts: { initial: boolean },
): { lib: Library; hashes: Record<string, string>; removed: Workout[] } {
  let { workouts, plans, sessions } = lib;
  const hashes = { ...expected };
  const removed: Workout[] = [];
  const { records } = recordsOf(lib);
  for (const ch of remote) {
    const key = keyOf(ch.kind, ch.id);
    if (!opts.initial) {
      const local = records.get(key);
      const now = local ? fingerprint(local) : undefined;
      if (now !== expected[key]) continue;
    }
    if (ch.data === null) {
      delete hashes[key];
      if (ch.kind === 'workout') {
        const gone = workouts.find((w) => w.id === ch.id);
        // A workout being imported on this phone again stays.
        if (gone && gone.status !== 'processing') {
          removed.push(gone);
          workouts = workouts.filter((w) => w.id !== ch.id);
        }
      } else if (ch.kind === 'plan') plans = plans.filter((p) => p.id !== ch.id);
      else sessions = sessions.filter((s) => s.id !== ch.id);
      continue;
    }
    hashes[key] = fingerprint(ch.data);
    if (ch.kind === 'workout') {
      const w = ch.data as unknown as Workout;
      const i = workouts.findIndex((x) => x.id === ch.id);
      if (i >= 0) {
        // An import running on this phone again keeps going; it syncs once it's done.
        if (workouts[i]!.status === 'processing') continue;
        workouts = workouts.map((x) => (x.id === ch.id ? w : x));
      } else workouts = insertByTime(workouts, w, (x) => x.createdAt);
    } else if (ch.kind === 'plan') {
      const p = ch.data as unknown as Plan;
      plans = plans.some((x) => x.id === p.id) ? plans.map((x) => (x.id === p.id ? p : x)) : [...plans, p];
    } else {
      const s = ch.data as unknown as Session;
      sessions = sessions.some((x) => x.id === s.id) ? sessions.map((x) => (x.id === s.id ? s : x)) : insertByTime(sessions, s, (x) => x.startedAt);
    }
  }
  return { lib: { workouts, plans, sessions }, hashes, removed };
}

/**
 * First sync on a phone that already has workouts: its untouched sample workouts are dropped when the
 * account already has the same sample, so signing in on a second phone doesn't list them twice.
 * Plans and history pointing at a dropped sample move to the account's copy.
 */
export function dropDuplicateSamples(lib: Library, remote: Change[], sampleTitles: Set<string>): Library {
  const remoteByTitle = new Map<string, string>();
  for (const ch of remote) {
    if (ch.kind !== 'workout' || !ch.data) continue;
    const title = (ch.data as { title?: string }).title;
    if (title && sampleTitles.has(title)) remoteByTitle.set(title, ch.id);
  }
  const moved = new Map<string, string>();
  const workouts = lib.workouts.filter((w) => {
    const other = remoteByTitle.get(w.title);
    if (!other || other === w.id || !sampleTitles.has(w.title)) return true;
    // Played, hearted or edited samples are the person's own now: keep them.
    if (w.timesCompleted > 0 || w.favorite || w.source?.url || w.mergedFrom?.length || w.updatedAt !== w.createdAt) return true;
    moved.set(w.id, other);
    return false;
  });
  if (!moved.size) return lib;
  return {
    workouts,
    plans: lib.plans.map((p) => (moved.has(p.workoutId) ? { ...p, workoutId: moved.get(p.workoutId)! } : p)),
    sessions: lib.sessions.map((s) => (moved.has(s.workoutId) ? { ...s, workoutId: moved.get(s.workoutId)! } : s)),
  };
}

/** The pictures kept on the phone (`local:…`) that a workout shows. */
export function keptPictures(w: { source?: Workout['source']; creators?: Workout['creators']; blocks?: Workout['blocks'] }): string[] {
  const sources = [w.source, ...(w.blocks ?? []).map((b) => b.source)];
  return [
    ...sources.map((s) => s?.thumbnailUrl),
    ...sources.map((s) => s?.creator?.avatarUrl),
    ...(w.creators ?? []).map((c) => c.avatarUrl),
    ...(w.blocks ?? []).flatMap((b) => b.exercises.map((e) => e.still)),
  ].filter((p): p is string => Boolean(p?.startsWith('local:')));
}

/**
 * A round that would delete nearly everything this phone has synced looks like a library that didn't
 * load, not like a person deleting workouts one by one. Cloud sync pauses instead of sending it, until
 * the person confirms with Sync now.
 */
export function looksLikeLostLibrary(changes: Change[], state: Pick<SyncState, 'hashes'>): boolean {
  const deletes = changes.filter((c) => c.data === null).length;
  const known = Object.keys(state.hashes).length;
  return deletes >= 5 && deletes >= known * 0.8;
}

/**
 * The records on this phone that were synced with another account (its last sync state), and so belong
 * to it: a different account signing in on this phone must not take them over without asking.
 * Records made while signed out (or before ever signing in) aren't anyone's yet, and merge as usual.
 */
export function otherAccountKeys(lib: Library, other: Pick<SyncState, 'hashes'> | null): Set<string> {
  const out = new Set<string>();
  if (!other) return out;
  const { records } = recordsOf(lib);
  for (const key of records.keys()) if (other.hashes[key] !== undefined) out.add(key);
  return out;
}

/** The library without these records (`kind:id` keys). */
export function withoutKeys(lib: Library, keys: Set<string>): Library {
  if (!keys.size) return lib;
  return {
    workouts: lib.workouts.filter((w) => !keys.has(keyOf('workout', w.id))),
    plans: lib.plans.filter((p) => !keys.has(keyOf('plan', p.id))),
    sessions: lib.sessions.filter((s) => !keys.has(keyOf('session', s.id))),
  };
}
