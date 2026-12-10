/**
 * Before the app was called wodstash its saved data used "save-fit" / "savefit" names. The new
 * names are read first; when one is empty, the old one is copied over (and removed) so an
 * existing install keeps its workouts, settings, account and sync state.
 */
export function legacyKey(k: string): string | null {
  if (k === 'wodstash') return 'save-fit';
  if (k === 'wodstash-stream-addresses') return 'save-fit-stream-addresses';
  if (k.startsWith('wodstash-')) return `savefit-${k.slice('wodstash-'.length)}`;
  return null;
}

interface AsyncStringStore {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
  removeItem: (k: string) => Promise<void>;
}

export function withLegacyKeys(store: AsyncStringStore): AsyncStringStore {
  return {
    getItem: async (k) => {
      const value = await store.getItem(k);
      const old = legacyKey(k);
      if (value != null || !old) return value;
      const oldValue = await store.getItem(old);
      if (oldValue == null) return null;
      await store.setItem(k, oldValue);
      await store.removeItem(old).catch(() => {});
      return oldValue;
    },
    setItem: (k, v) => store.setItem(k, v),
    removeItem: async (k) => {
      const old = legacyKey(k);
      if (old) await store.removeItem(old).catch(() => {});
      await store.removeItem(k);
    },
  };
}
