import * as SecureStore from 'expo-secure-store';

/**
 * The account's session token, in the phone's secure storage (Keychain / Keystore). On iOS the
 * Keychain survives a reinstall, so a reinstalled app keeps its account, plan and credits.
 */
const KEY = 'savefit-session';
let cached: string | null = null;
let loaded = false;

export async function loadSession(): Promise<string | null> {
  if (!loaded) {
    cached = await SecureStore.getItemAsync(KEY).catch(() => null);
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
  else await SecureStore.deleteItemAsync(KEY).catch(() => {});
  cached = token;
  loaded = true;
}
