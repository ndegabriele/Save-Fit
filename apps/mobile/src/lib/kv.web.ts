// Web preview only: localStorage. (expo-sqlite on web needs extra wasm setup.)
import { withLegacyKeys } from './legacy-keys';

export const kv = withLegacyKeys({
  getItem: async (k: string) => globalThis.localStorage?.getItem(k) ?? null,
  setItem: async (k: string, v: string) => globalThis.localStorage?.setItem(k, v),
  removeItem: async (k: string) => globalThis.localStorage?.removeItem(k),
});
