import * as SecureStore from 'expo-secure-store';

/**
 * The account's session token, in the phone's secure storage (Keychain / Keystore). On iOS the
 * Keychain survives a reinstall, so a reinstalled app keeps its account, plan and credits.
 */
const KEY = 'wodstash-session';
/** The name before the app was called wodstash: read once and moved to KEY. */
const OLD_KEY = 'savefit-session';
let cached: string | null = null;
let loaded = false;

export async function loadSession(): Promise<string | null> {
  if (!loaded) {
    cached = await SecureStore.getItemAsync(KEY).catch(() => null);
    if (!cached) {
      const old = await SecureStore.getItemAsync(OLD_KEY).catch(() => null);
      if (old) {
        await SecureStore.setItemAsync(KEY, old).catch(() => {});
        await SecureStore.deleteItemAsync(OLD_KEY).catch(() => {});
        cached = old;
      }
    }
    loaded = true;
  }
  return cached;
}

/** The token if it has been read already (for building request headers synchronously). */
export function currentSession(): string | null {
  return cached;
}

export async function setSession(token: string | null): Promise<void> {
  if (token) await SecureStore.setItemAsync(KEY, token);
  else {
    await SecureStore.deleteItemAsync(KEY).catch(() => {});
    await SecureStore.deleteItemAsync(OLD_KEY).catch(() => {});
  }
  cached = token;
  loaded = true;
}
