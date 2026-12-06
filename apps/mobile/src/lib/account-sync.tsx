import { useEffect } from 'react';
import { AppState } from 'react-native';
import { ensureAccount, useAccount } from './account';
import { identify } from './purchases';
import { useStore } from './store';

/**
 * Mounted once at the root: makes sure this phone has an account (anonymous at first), refreshes its
 * numbers whenever the app comes back to the foreground, and keeps RevenueCat on the same account.
 */
export function AccountSync() {
  const id = useAccount((s) => s.account?.id);
  // A new server address (Settings → Server) means a different server with its own accounts.
  const apiUrl = useStore((s) => s.settings.apiUrl);

  useEffect(() => {
    void ensureAccount();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void ensureAccount();
    });
    return () => sub.remove();
  }, [apiUrl]);

  useEffect(() => {
    if (id) void identify(id);
  }, [id]);

  return null;
}
