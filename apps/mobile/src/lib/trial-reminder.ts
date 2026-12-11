import { Platform } from 'react-native';
import { useAccount, type Account } from './account';
import { kv } from './kv';
import { STORE_NAME } from './plans';
import { reminderTime } from './price-terms';

/**
 * The free trial's reminder: a local notification a little over a day before the trial ends, saying
 * when the first payment is taken and how to cancel. Promised on the trial screen, so it has to be right:
 * - scheduled straight after the trial starts (asking for notification permission then);
 * - moved when the server says the trial ends at another time (another phone, a restore);
 * - removed when the trial is cancelled, has turned into a paid plan, or the account changes.
 * Local only: nothing is sent from a server and no push entitlement is needed.
 */

const ID = 'wodstash-trial-ending';
const SAVED = 'wodstash-trial-reminder';

interface Saved {
  endsAt: number;
  /** "€39.99 a year", from the store at purchase time. */
  price: string | null;
  accountId: string | null;
}

type NotificationsModule = typeof import('expo-notifications');
let mod: NotificationsModule | null | undefined;
function notifications(): NotificationsModule | null {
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

const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

async function readSaved(): Promise<Saved | null> {
  const raw = await kv.getItem(SAVED).catch(() => null);
  try {
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

async function place(N: NotificationsModule, s: Saved): Promise<boolean> {
  await N.cancelScheduledNotificationAsync(ID).catch(() => {});
  const at = reminderTime(s.endsAt);
  if (!at) return false;
  await N.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: 'Your free trial ends tomorrow',
      body: `wodstash plus starts on ${when(s.endsAt)}${s.price ? ` at ${s.price}` : ''}. Not for you? Cancel in your ${STORE_NAME} settings before then.`,
      data: { url: '/plan' },
    },
    trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: new Date(at) },
  });
  return true;
}

/**
 * Right after a trial starts. Asks for permission if it hasn't been asked yet.
 * Returns false when the reminder couldn't be set (permission refused, or no notifications here).
 */
export async function remindBeforeTrialEnds(endsAt: number, price: string | null): Promise<boolean> {
  const N = notifications();
  const saved: Saved = { endsAt, price, accountId: useAccount.getState().account?.id ?? null };
  await kv.setItem(SAVED, JSON.stringify(saved)).catch(() => {});
  if (!N) return false;
  try {
    let perm = await N.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await N.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
    if (!perm.granted && perm.ios?.status !== N.IosAuthorizationStatus.PROVISIONAL) return false;
    return await place(N, saved);
  } catch (e) {
    console.warn('wodstash: trial reminder not set', e);
    return false;
  }
}

/** Removes the reminder (trial cancelled, paid, signed out or deleted). */
export async function cancelTrialReminder(): Promise<void> {
  await kv.removeItem(SAVED).catch(() => {});
  await notifications()?.cancelScheduledNotificationAsync(ID).catch(() => {});
}

/** Keeps the reminder in step with what the server says. Never asks for permission. */
export async function syncTrialReminder(a: Account | null): Promise<void> {
  if (!a) return;
  const saved = await readSaved();
  const live = a.trial && a.willRenew !== false && a.planExpiresAt;
  if (!live) {
    // Right after buying, the server can still say "free" for a few seconds (the store's webhook is on
    // its way): keep a reminder this account just set until its trial would have ended.
    const justBought = a.plan === 'free' && saved && saved.accountId === a.id && saved.endsAt > Date.now();
    if (!justBought && (saved || (await hasReminder()))) await cancelTrialReminder();
    return;
  }
  const endsAt = a.planExpiresAt as number;
  // Same trial, same end (within a minute): nothing to do.
  if (saved && saved.accountId === a.id && Math.abs(saved.endsAt - endsAt) < 60_000 && (await hasReminder())) return;
  const next: Saved = { endsAt, price: saved?.accountId === a.id ? saved.price : null, accountId: a.id };
  await kv.setItem(SAVED, JSON.stringify(next)).catch(() => {});
  const N = notifications();
  if (!N) return;
  const perm = await N.getPermissionsAsync().catch(() => null);
  if (perm?.granted) await place(N, next).catch(() => {});
}

async function hasReminder(): Promise<boolean> {
  const N = notifications();
  if (!N) return false;
  const all = await N.getAllScheduledNotificationsAsync().catch(() => []);
  return all.some((n) => n.identifier === ID);
}

let started = false;
/**
 * Once at launch: shows the reminder even when the app is open, sends a tap on it to the Plan page,
 * and follows account changes.
 */
export function startTrialReminders(open: (url: string) => void): () => void {
  const N = notifications();
  if (!N || started) return () => {};
  started = true;
  N.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  const tap = N.addNotificationResponseReceivedListener((r) => {
    const url = r.notification.request.content.data?.url;
    if (typeof url === 'string') open(url);
  });
  let last: string | null = null;
  const follow = (a: Account | null) => {
    const key = a ? `${a.id}|${a.trial}|${a.willRenew}|${a.planExpiresAt}` : null;
    if (key === last) return;
    last = key;
    void syncTrialReminder(a);
  };
  follow(useAccount.getState().account);
  const unsub = useAccount.subscribe((s) => follow(s.account));
  return () => {
    tap.remove();
    unsub();
    started = false;
  };
}
