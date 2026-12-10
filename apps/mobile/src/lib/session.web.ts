// Web preview only: no secure storage in the browser, so the session lives in localStorage.
const KEY = 'wodstash-session';
const OLD_KEY = 'savefit-session';
let cached: string | null = null;
let loaded = false;

export async function loadSession(): Promise<string | null> {
  if (!loaded) {
    cached = globalThis.localStorage?.getItem(KEY) ?? globalThis.localStorage?.getItem(OLD_KEY) ?? null;
    if (cached) globalThis.localStorage?.setItem(KEY, cached);
    globalThis.localStorage?.removeItem(OLD_KEY);
    loaded = true;
  }
  return cached;
}

export function currentSession(): string | null {
  return cached;
}

export async function setSession(token: string | null): Promise<void> {
  if (token) globalThis.localStorage?.setItem(KEY, token);
  else globalThis.localStorage?.removeItem(KEY);
  cached = token;
  loaded = true;
}
