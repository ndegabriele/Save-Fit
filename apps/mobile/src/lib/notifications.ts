import { Platform } from 'react-native';

/**
 * wodstash's notifications, one place for both phones. Everything is a LOCAL notification scheduled by
 * the app with expo-notifications (iOS UNUserNotificationCenter, Android NotificationManager + alarms):
 * no server, no push token, no account needed, works offline. Push (server-sent) can be added later on
 * the same module without changing what the user sees.
 *
 * Two kinds, each with its own switch in Settings → Notifications and, on Android, its own channel
 * (so people can also tune them in the phone's own settings):
 * - `workouts`: the morning reminder on days a workout is planned (lib/workout-reminders);
 * - `account`: important notes about the account, such as the free trial ending (lib/trial-reminder).
 */

export type NotificationsModule = typeof import('expo-notifications');
export type NotificationKind = 'workouts' | 'account';
export type NotifyPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable';

const CHANNELS: Record<NotificationKind, { name: string; description: string }> = {
  workouts: { name: 'Workout reminders', description: 'A reminder on days you planned a workout' },
  account: { name: 'Important updates', description: 'Your free trial ending and other account news' },
};

let mod: NotificationsModule | null | undefined;
/** The native module, or null where there is none (web, a build without it). Loaded lazily so web never imports it. */
export function notifications(): NotificationsModule | null {
  if (mod !== undefined) return mod;
  if (Platform.OS === 'web') return (mod = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('expo-notifications') as NotificationsModule;
  } catch {
    mod = null;
  }
  return mod;
}

/** What the phone allows right now. iOS provisional (quiet delivery) counts as allowed. Never asks. */
export async function notifyPermission(): Promise<NotifyPermission> {
  const N = notifications();
  if (!N) return 'unavailable';
  const p = await N.getPermissionsAsync().catch(() => null);
  if (!p) return 'unavailable';
  if (p.granted || p.ios?.status === N.IosAuthorizationStatus.PROVISIONAL) return 'granted';
  return p.canAskAgain ? 'undetermined' : 'denied';
}

/** Asks once if it hasn't been asked (the system shows its dialog only the first time). True when allowed. */
export async function askToNotify(): Promise<boolean> {
  const N = notifications();
  if (!N) return false;
  try {
    const now = await notifyPermission();
    if (now !== 'undetermined') return now === 'granted';
    await ensureChannels(N); // Android 13+ shows the dialog only once a channel exists.
    const p = await N.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
    return p.granted || p.ios?.status === N.IosAuthorizationStatus.PROVISIONAL;
  } catch (e) {
    console.warn('wodstash: notification permission', e);
    return false;
  }
}

let channelsReady: Promise<void> | null = null;
function ensureChannels(N: NotificationsModule): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  channelsReady ??= Promise.all(
    (Object.keys(CHANNELS) as NotificationKind[]).map((id) =>
      N.setNotificationChannelAsync(id, {
        name: CHANNELS[id].name,
        description: CHANNELS[id].description,
        importance: N.AndroidImportance.DEFAULT,
        lightColor: '#C9FB10',
      }),
    ),
  )
    .then(() => undefined)
    .catch((e) => {
      channelsReady = null;
      console.warn('wodstash: notification channels', e);
    });
  return channelsReady;
}

/**
 * Schedules (or replaces, by identifier) one notification at a time of day. Never asks for permission:
 * call askToNotify at a moment the person understands (turning a switch on, planning a workout).
 */
export async function scheduleAt(
  N: NotificationsModule,
  kind: NotificationKind,
  identifier: string,
  at: number,
  content: { title: string; body: string; url?: string },
): Promise<void> {
  await ensureChannels(N);
  await N.cancelScheduledNotificationAsync(identifier).catch(() => {});
  await N.scheduleNotificationAsync({
    identifier,
    content: { title: content.title, body: content.body, data: content.url ? { url: content.url } : {} },
    trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: kind },
  });
}

/** Identifiers of everything this app has scheduled. */
export async function scheduledIds(N: NotificationsModule): Promise<string[]> {
  const all = await N.getAllScheduledNotificationsAsync().catch(() => []);
  return all.map((n) => n.identifier);
}

let started = false;
/**
 * Once at launch: shows notifications even while the app is open, and sends a tap on one (also the tap
 * that launched the app) to the page in its `url`.
 */
export function startNotifications(open: (url: string) => void): () => void {
  const N = notifications();
  if (!N || started) return () => {};
  started = true;
  void ensureChannels(N);
  N.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  const go = (r: { notification: { request: { content: { data?: Record<string, unknown> | null } } } } | null) => {
    const url = r?.notification.request.content.data?.url;
    if (typeof url === 'string') open(url);
  };
  const tap = N.addNotificationResponseReceivedListener((r) => {
    go(r);
    // Consumed: otherwise the next cold launch would read it back as "the tap that opened the app".
    void N.clearLastNotificationResponseAsync().catch(() => {});
  });
  // A tap that opened the app from closed arrives before the listener exists.
  void N.getLastNotificationResponseAsync()
    .then((r) => {
      if (!r) return;
      go(r);
      return N.clearLastNotificationResponseAsync();
    })
    .catch(() => {});
  return () => {
    tap.remove();
    started = false;
  };
}
