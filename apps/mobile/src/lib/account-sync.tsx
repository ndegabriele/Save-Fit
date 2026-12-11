import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { ensureAccount, useAccount } from './account';
import { identify } from './purchases';
import { useStore } from './store';
import { startTrialReminders } from './trial-reminder';

/**
 * Mounted once at the root: makes sure this phone has an account (anonymous at first), refreshes its
 * numbers whenever the app comes back to the foreground, and keeps RevenueCat on the same account.
 * Also keeps the free trial's reminder in step with the account.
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

  useEffect(() => startTrialReminders((url) => router.push(url as never)), []);

  return null;
}
