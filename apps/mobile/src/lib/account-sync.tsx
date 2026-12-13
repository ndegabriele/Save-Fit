import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { ensureAccount, useAccount } from './account';
import { identify } from './purchases';
import { useStore } from './store';
import { startNotifications } from './notifications';
import { startTrialReminders } from './trial-reminder';
import { startWorkoutReminders } from './workout-reminders';

/**
 * Mounted once at the root: makes sure this phone has an account (anonymous at first), refreshes its
 * numbers whenever the app comes back to the foreground, and keeps RevenueCat on the same account.
 * Also starts notifications: taps open the right page, and the free trial's reminder and the
 * workout-day reminders follow the account, the calendar and Settings once the library has loaded.
 */
export function AccountSync() {
  const id = useAccount((s) => s.account?.id);
  // A new server address (Settings → Server) means a different server with its own accounts.
  const apiUrl = useStore((s) => s.settings.apiUrl);
  const hydrated = useStore((s) => s.hydrated);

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

  useEffect(() => startNotifications((url) => router.push(url as never)), []);

  useEffect(() => {
    if (!hydrated) return;
    const stopTrial = startTrialReminders();
    const stopWorkouts = startWorkoutReminders();
    return () => {
      stopTrial();
      stopWorkouts();
    };
  }, [hydrated]);

  return null;
}
