import { AppState } from 'react-native';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

interface StringStore {
  getItem: (k: string) => Promise<string | null> | string | null;
  setItem: (k: string, v: string) => Promise<void> | void;
  removeItem: (k: string) => Promise<void> | void;
}

/** How long after the last change the library is written to disk. */
const WRITE_DELAY_MS = 500;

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

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    for (const [k, v] of pending) {
      pending.delete(k);
      try {
        void store.setItem(k, JSON.stringify(v));
      } catch (e) {
        console.warn('Save Fit: could not save', e);
      }
    }
  };
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') flush();
  });

  return {
    getItem: async (k) => {
      const queued = pending.get(k);
      if (queued) return queued;
      const raw = await store.getItem(k);
      return raw ? (JSON.parse(raw) as StorageValue<S>) : null;
    },
    setItem: (k, v) => {
      pending.set(k, v);
      if (!timer) timer = setTimeout(flush, WRITE_DELAY_MS);
    },
    removeItem: (k) => {
      pending.delete(k);
      return store.removeItem(k);
    },
  };
}
