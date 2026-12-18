import { AppState } from 'react-native';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

interface StringStore {
  getItem: (k: string) => Promise<string | null> | string | null;
  setItem: (k: string, v: string) => Promise<void> | void;
  removeItem: (k: string) => Promise<void> | void;
}

/** How long after the last change the library is written to disk. */
const WRITE_DELAY_MS = 500;

const flushers = new Set<() => Promise<void>>();

/**
 * True while the saved library couldn't be read (or hasn't been read yet past the start-up wait).
 * Nothing is written then: an empty or sample library must never replace the person's real one.
 */
let writesBlocked = false;
export const setWritesBlocked = (blocked: boolean) => {
  writesBlocked = blocked;
};
export const areWritesBlocked = () => writesBlocked;

/** Writes every pending change now and waits for it (cloud sync does this before it records what it synced). */
export async function flushStorage(): Promise<void> {
  await Promise.all([...flushers].map((f) => f()));
}

/**
 * Zustand storage that writes at most every WRITE_DELAY_MS instead of on every change.
 * The whole library is one JSON document, and edits save as you type (titles, steps, steppers):
 * serialising and writing it on each keystroke is the app's busiest work while editing.
 * Anything pending is written straight away when the app leaves the foreground, so closing or
 * swiping the app away doesn't lose the last edit.
 */
export function debouncedJSONStorage<S>(store: StringStore): PersistStorage<S> {
  const pending = new Map<string, StorageValue<S>>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = async () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    const writes: (Promise<void> | void)[] = [];
    for (const [k, v] of pending) {
      pending.delete(k);
      if (writesBlocked) continue;
      try {
        writes.push(Promise.resolve(store.setItem(k, JSON.stringify(v))).catch((e) => console.warn('wodstash: could not save', e)));
      } catch (e) {
        console.warn('wodstash: could not save', e);
      }
    }
    await Promise.all(writes);
  };
  flushers.add(flush);
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') void flush();
  });

  return {
    getItem: async (k) => {
      const queued = pending.get(k);
      if (queued) return queued;
      let raw: string | null;
      try {
        raw = await store.getItem(k);
      } catch (e) {
        writesBlocked = true;
        throw e;
      }
      if (!raw) return null;
      try {
        return JSON.parse(raw) as StorageValue<S>;
      } catch (e) {
        // Unreadable: stop all writes and keep a copy of what was there, so it can still be recovered.
        writesBlocked = true;
        await Promise.resolve(store.setItem(`${k}-unreadable-${Date.now()}`, raw)).catch(() => {});
        throw e;
      }
    },
    setItem: (k, v) => {
      if (writesBlocked) return;
      pending.set(k, v);
      if (!timer) timer = setTimeout(() => void flush(), WRITE_DELAY_MS);
    },
    removeItem: (k) => {
      pending.delete(k);
      return store.removeItem(k);
    },
  };
}
