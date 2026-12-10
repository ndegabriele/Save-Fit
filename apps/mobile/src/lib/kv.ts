// Native: SQLite-backed key-value store (in Expo Go too).
import Storage from 'expo-sqlite/kv-store';
import { withLegacyKeys } from './legacy-keys';

export const kv = withLegacyKeys({
  getItem: (k) => Storage.getItem(k),
  setItem: (k, v) => Storage.setItem(k, v),
  removeItem: (k) => Storage.removeItem(k),
});
