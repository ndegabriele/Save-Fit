import { Directory, File, Paths, UploadType } from 'expo-file-system';
import { useEffect } from 'react';
import { Alert, AppState } from 'react-native';
import { create } from 'zustand';
import { useAccount } from './account';
import { ApiError, apiUrl, headers, json, request } from './api';
import { kv } from './kv';
import { dropFile, LOCAL } from './local-files';
import { SAMPLE_WORKOUTS } from './samples';
import { flushStorage } from './persist';
import { loadSession } from './session';
import { useStore } from './store';
import { applyRemote, dropDuplicateSamples, emptyState, keptPictures, keyOf, localChanges, looksLikeLostLibrary, otherAccountKeys, settledDirty, withoutKeys, type Change, type Library, type SyncState } from './sync-core';

/**
 * Cloud sync: a signed-in account's workouts (with favourites, edits and trims), calendar plans and
 * history follow it to every phone and iPad it's signed in on. Anonymous accounts stay on their phone.
 *
 * Runs a couple of seconds after any change, when the app comes back to the foreground, and right after
 * signing in (the first time, the phone's library and the account's are merged). Offline changes wait
 * for the next round: nothing is lost, because each round works out what changed from fingerprints.
 * See lib/sync-core for the rules and server/src/sync.ts for the server's side.
 */

export interface SyncStatus {
  /** When the last round finished (ms). */
  lastSyncedAt: number | null;
  syncing: boolean;
  /** The last round failed (offline, server busy). It tries again on the next change or launch. */
  error: string | null;
  /** Pictures not synced yet (refused by the server, or not fetched): the workouts synced, these didn't. */
  picturesWaiting: number;
}

export const useSyncStatus = create<SyncStatus>(() => ({ lastSyncedAt: null, syncing: false, error: null, picturesWaiting: 0 }));

/** Changes sent per request (a library of hundreds of workouts goes over several). */
const BATCH = 100;
/** Pictures sent or fetched per round. */
const PICTURES_PER_ROUND = 60;
const SAMPLE_TITLES = new Set(SAMPLE_WORKOUTS.map((w) => w.title).filter((t): t is string => Boolean(t)));

const stateKey = (accountId: string) => `wodstash-sync:${accountId}`;
/** The account this phone's library last synced with (another one signing in here must not take it over unasked). */
const OWNER_KEY = 'wodstash-sync-owner';

async function loadState(accountId: string): Promise<SyncState> {
  const raw = await kv.getItem(stateKey(accountId)).catch(() => null);
  if (!raw) return emptyState();
  try {
    return { ...emptyState(), ...(JSON.parse(raw) as Partial<SyncState>) };
  } catch {
    return emptyState();
  }
}

/**
 * Records what was synced. The library is written to disk first: a sync state that's newer than the
 * saved library would, after the app was killed in between, make records look deleted or edited.
 */
async function saveState(accountId: string, state: SyncState) {
  await flushStorage();
  await kv.setItem(stateKey(accountId), JSON.stringify(state));
}

/** Forgets what was synced with an account (it was deleted). */
export async function forgetSync(accountId: string) {
  await kv.removeItem(stateKey(accountId)).catch(() => {});
}

const libraryOf = (): Library => {
  const { workouts, plans, sessions } = useStore.getState();
  return { workouts, plans, sessions };
};

/** True while sync itself is writing the library, so its own write doesn't start another round. */
let applying = false;

function commit(next: Library) {
  const now = useStore.getState();
  const patch: Partial<Library> = {};
  if (next.workouts !== now.workouts) patch.workouts = next.workouts;
  if (next.plans !== now.plans) patch.plans = next.plans;
  if (next.sessions !== now.sessions) patch.sessions = next.sessions;
  if (!Object.keys(patch).length) return;
  applying = true;
  try {
    useStore.setState(patch);
  } finally {
    applying = false;
  }
}

// ---- Pictures kept on the phone ----

const phoneFile = (path: string) => new File(Paths.document, path.slice(LOCAL.length));
const exists = (path: string) => {
  try {
    return phoneFile(path).exists;
  } catch {
    return false;
  }
};
const fileUrl = (path: string) => `${apiUrl()}/v1/sync/files/${path.slice(LOCAL.length)}`;
/** Pictures that couldn't be fetched, and when: tried again after a while (offline, or not uploaded yet by the other phone). */
const missing = new Map<string, number>();
const RETRY_PICTURE_MS = 5 * 60_000;
const recentlyMissing = (path: string) => {
  const at = missing.get(path);
  return at !== undefined && Date.now() - at < RETRY_PICTURE_MS;
};

function authHeaders(): Record<string, string> {
  const { 'Content-Type': _json, ...rest } = headers();
  return rest;
}

/** Sends this phone's pictures that the server doesn't have yet. */
async function uploadPictures(state: SyncState): Promise<void> {
  const sent = new Set(state.uploaded);
  if (retryRejected) state.rejected = [];
  const rejected = new Set(state.rejected ?? []);
  const todo = [...new Set(useStore.getState().workouts.filter((w) => w.status !== 'processing').flatMap(keptPictures))].filter((p) => !sent.has(p) && !rejected.has(p) && exists(p));
  for (const path of todo.slice(0, PICTURES_PER_ROUND)) {
    try {
      const res = await phoneFile(path).upload(fileUrl(path), { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, headers: authHeaders(), mimeType: 'image/jpeg' });
      if (res.status >= 200 && res.status < 300) sent.add(path);
      // Too big or full: not tried again on every round, but counted as waiting (Sync now tries again).
      else if (res.status === 413) rejected.add(path);
      else break;
    } catch {
      break;
    }
  }
  state.uploaded = [...sent];
  state.rejected = [...rejected];
}

/** Fetches pictures the library shows that aren't on this phone (made on another one). */
async function downloadPictures(workouts: { source?: unknown; creators?: unknown; blocks?: unknown }[], state: SyncState): Promise<void> {
  const want = [...new Set(workouts.flatMap((w) => keptPictures(w as Parameters<typeof keptPictures>[0])))].filter((p) => !recentlyMissing(p) && !exists(p));
  const sent = new Set(state.uploaded);
  const queue = want.slice(0, PICTURES_PER_ROUND * 4);
  const worker = async () => {
    for (let path = queue.shift(); path; path = queue.shift()) {
      try {
        const dest = phoneFile(path);
        new Directory(Paths.document, path.slice(LOCAL.length).split('/')[0]!).create({ intermediates: true, idempotent: true });
        await File.downloadFileAsync(fileUrl(path), dest, { headers: authHeaders(), idempotent: true });
        sent.add(path);
        missing.delete(path);
      } catch {
        missing.set(path, Date.now());
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  state.uploaded = [...sent];
}

// ---- Rounds ----

interface Answer {
  changes: Change[];
  cursor: number;
  more: boolean;
}

/** Asks whether workouts another account synced on this phone go to this account too. True = add them. */
function askAboutOtherAccount(workouts: number): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      'Workouts from another account',
      `This phone still has ${workouts} ${workouts === 1 ? 'workout' : 'workouts'} from the account that was signed in here before. They’re safe in that account. Add them to this account too, or remove them from this phone?`,
      [
        { text: 'Remove from this phone', style: 'destructive', onPress: () => resolve(false) },
        { text: 'Add to this account', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    ),
  );
}

/**
 * First sync of an account on a phone whose library last synced with a different account: the records
 * that belong to that account only go up if the person says so; otherwise they leave this phone (the
 * other account still has them).
 */
async function separateOtherAccount(accountId: string): Promise<void> {
  const owner = await kv.getItem(OWNER_KEY).catch(() => null);
  if (!owner || owner === accountId) return;
  const theirs = otherAccountKeys(libraryOf(), await loadState(owner));
  const workouts = [...theirs].filter((k) => k.startsWith('workout:')).length;
  if (!theirs.size) return;
  if (workouts && (await askAboutOtherAccount(workouts))) return;
  const before = libraryOf();
  const kept = withoutKeys(before, theirs);
  commit(kept);
  const still = new Set(kept.workouts.flatMap(keptPictures));
  for (const w of before.workouts) if (theirs.has(keyOf('workout', w.id))) for (const p of keptPictures(w)) if (!still.has(p)) dropFile(p);
}

/** Set by Sync now: the person confirms a round that removes most of the library from their account. */
let confirmDeletes = false;
/** Set by Sync now: pictures the server refused are tried again. */
let retryRejected = false;

async function round(): Promise<void> {
  const account = useAccount.getState().account;
  // A library that hasn't loaded (or couldn't be read) is never synced: it would look like everything was deleted.
  if (!account?.signedIn || !useStore.getState().hydrated || useStore.getState().loadIssue || !apiUrl()) return;
  await loadSession();
  let state = await loadState(account.id);
  if (!state.merged) {
    await separateOtherAccount(account.id);
    if (useAccount.getState().account?.id !== account.id) return;
  }

  for (let step = 0; step < 200; step++) {
    // Signed out or switched account meanwhile: stop; the next account's sync starts on its own.
    if (useAccount.getState().account?.id !== account.id) return;
    const initial = !state.merged;
    let changes: Change[] = [];
    let expected = state.hashes;
    let pending = 0;
    if (!initial) {
      await uploadPictures(state);
      const local = localChanges(libraryOf(), state, Date.now());
      if (!confirmDeletes && looksLikeLostLibrary(local.changes, state)) {
        throw new Error('Sync paused: most of your workouts are gone from this phone. Tap Sync now to remove them from your account too.');
      }
      // Remember when each waiting change was first seen before trying to send it (offline, this round fails).
      state = { ...state, dirty: local.dirty };
      await saveState(account.id, state);
      changes = local.changes.slice(0, BATCH);
      pending = local.changes.length - changes.length;
      expected = { ...state.hashes };
      for (const c of changes) {
        const k = keyOf(c.kind, c.id);
        if (c.data) expected[k] = local.hashes[k]!;
        else delete expected[k];
      }
    }

    const res = await json<Answer>(
      await request(`${apiUrl()}/v1/sync`, { method: 'POST', headers: headers(), body: JSON.stringify({ since: state.cursor, changes }) }, 60_000),
    );
    if (useAccount.getState().account?.id !== account.id) return;

    const incoming = res.changes.filter((c) => c.kind === 'workout' && c.data).map((c) => c.data as Parameters<typeof keptPictures>[0]);
    // Pictures first, so a workout from another phone shows its cover as soon as it appears.
    if (incoming.length) await downloadPictures(incoming, state);

    let lib = libraryOf();
    if (initial) lib = dropDuplicateSamples(lib, res.changes, SAMPLE_TITLES);
    const applied = applyRemote(lib, res.changes, expected, { initial });
    commit(applied.lib);
    // Deleted on another phone: its pictures go too, unless another workout still shows them.
    const still = new Set(applied.lib.workouts.flatMap(keptPictures));
    for (const w of applied.removed) for (const p of keptPictures(w)) if (!still.has(p)) dropFile(p);

    state = { ...state, cursor: res.cursor, hashes: applied.hashes, dirty: settledDirty(state.dirty, applied.hashes) };
    if (initial && !res.more) state.merged = true;
    await saveState(account.id, state);

    // Keep going while the server has more pages, the phone has more to send, or the first merge just
    // finished (the phone's own workouts go up next).
    if (res.more || pending > 0 || (initial && state.merged)) continue;
    break;
  }
  // Anything still missing (a failed download earlier).
  await downloadPictures(useStore.getState().workouts, state);
  await saveState(account.id, state);
  useSyncStatus.setState({ picturesWaiting: (state.rejected?.length ?? 0) + missing.size });
  if (state.merged) await kv.setItem(OWNER_KEY, account.id).catch(() => {});
}

let running: Promise<void> | null = null;
let again = false;

/** Syncs now (or once more after the round that's running). Never throws. `retryPictures`: try missing pictures straight away (Sync now). */
export function syncNow(opts: { retryPictures?: boolean; confirmDeletes?: boolean } = {}): Promise<void> {
  if (opts.retryPictures) {
    missing.clear();
    retryRejected = true;
  }
  if (opts.confirmDeletes) confirmDeletes = true;
  if (running) {
    again = true;
    return running;
  }
  useSyncStatus.setState({ syncing: true });
  running = (async () => {
    do {
      again = false;
      try {
        await round();
        useSyncStatus.setState({ lastSyncedAt: Date.now(), error: null });
      } catch (e) {
        const message = e instanceof ApiError || e instanceof Error ? e.message : 'Couldn’t sync';
        useSyncStatus.setState({ error: message });
        console.warn(`wodstash sync: ${message}`);
        return;
      }
    } while (again);
  })().finally(() => {
    running = null;
    confirmDeletes = false;
    retryRejected = false;
    useSyncStatus.setState({ syncing: false });
  });
  return running;
}

/** How long after a change the library is sent. */
const DELAY_MS = 2_000;

/** Mounted once at the root, next to AccountSync. */
export function CloudSync() {
  const id = useAccount((s) => s.account?.id);
  const signedIn = useAccount((s) => Boolean(s.account?.signedIn));
  const hydrated = useStore((s) => s.hydrated && !s.loadIssue);
  const server = useStore((s) => s.settings.apiUrl);

  useEffect(() => {
    if (!id || !signedIn || !hydrated) return;
    void syncNow();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useStore.subscribe((s, prev) => {
      if (applying) return;
      if (s.workouts === prev.workouts && s.plans === prev.plans && s.sessions === prev.sessions) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void syncNow(), DELAY_MS);
    });
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncNow();
      // Leaving the app: send what's waiting now rather than after the delay.
      else if (timer) {
        clearTimeout(timer);
        timer = undefined;
        void syncNow();
      }
    });
    return () => {
      unsub();
      app.remove();
      if (timer) clearTimeout(timer);
    };
  }, [id, signedIn, hydrated, server]);

  return null;
}
