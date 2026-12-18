import { AppState } from 'react-native';
import { useAccount, type Account } from './account';
import { kv } from './kv';
import { askToNotify, notifications, notifyPermission, scheduleAt, type NotificationsModule } from './notifications';
import { STORE_NAME } from './plans';
import { cancelBy, reminderTime, trialEndingTitle } from './price-terms';
import { useStore } from './store';

/**
 * The free trial's reminder: a local notification a little over a day before the trial ends, saying
 * when the first payment is taken and how to cancel. Promised on the trial screen, so it has to be right:
 * - scheduled straight after the trial starts (asking for notification permission then);
 * - moved when the server says the trial ends at another time (another phone, a restore);
 * - removed when the trial is cancelled, has turned into a paid plan, or the account changes.
 * - only while Settings → Notifications → Important updates is on (turning it back on puts it back).
 * Local only: nothing is sent from a server and no push entitlement is needed (lib/notifications).
 */

const alertsOn = () => useStore.getState().settings.accountAlerts;

const ID = 'wodstash-trial-ending';
const SAVED = 'wodstash-trial-reminder';

interface Saved {
  endsAt: number;
  /** "€39.99 a year", from the store at purchase time. */
  price: string | null;
  accountId: string | null;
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
  const at = reminderTime(s.endsAt);
  if (!at || !alertsOn()) {
    await N.cancelScheduledNotificationAsync(ID).catch(() => {});
    return false;
  }
  await scheduleAt(N, 'account', ID, at, {
    title: trialEndingTitle(at, s.endsAt),
    body: `wodstash plus starts on ${when(s.endsAt)}${s.price ? ` at ${s.price}` : ''}. Not for you? Cancel in your ${STORE_NAME} settings before ${when(cancelBy(s.endsAt))}.`,
    url: '/plan',
  });
  return true;
}

/**
 * Right after a trial starts. Asks for permission if it hasn't been asked yet.
 * Returns false when the reminder couldn't be set (permission refused, Important updates off, or no
 * notifications here).
 */
export async function remindBeforeTrialEnds(endsAt: number, price: string | null): Promise<boolean> {
  const N = notifications();
  const saved: Saved = { endsAt, price, accountId: useAccount.getState().account?.id ?? null };
  await kv.setItem(SAVED, JSON.stringify(saved)).catch(() => {});
  if (!N || !alertsOn()) return false;
  try {
    if (!(await askToNotify())) return false;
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
  // Important updates off: nothing stays scheduled, whatever the account says (what we know is kept below).
  if (!alertsOn()) await notifications()?.cancelScheduledNotificationAsync(ID).catch(() => {});
  const live = a.trial && a.willRenew !== false && a.planExpiresAt;
  if (!live) {
    // Right after buying, the server can still say "free" for a few seconds (the store's webhook is on
    // its way): keep a reminder this account just set until its trial would have ended.
    const justBought = a.plan === 'free' && saved && saved.accountId === a.id && saved.endsAt > Date.now();
    if (!justBought && (saved || (await hasReminder()))) await cancelTrialReminder();
    return;
  }
  const endsAt = a.planExpiresAt as number;
  // Important updates off: keep what we know, so turning it back on puts the reminder back.
  if (!alertsOn()) {
    if (!(saved && saved.accountId === a.id && saved.endsAt === endsAt)) await kv.setItem(SAVED, JSON.stringify({ endsAt, price: saved?.accountId === a.id ? saved.price : null, accountId: a.id })).catch(() => {});
    return;
  }
  // Same trial, same end (within a minute): nothing to do.
  if (saved && saved.accountId === a.id && Math.abs(saved.endsAt - endsAt) < 60_000 && (await hasReminder())) return;
  const next: Saved = { endsAt, price: saved?.accountId === a.id ? saved.price : null, accountId: a.id };
  await kv.setItem(SAVED, JSON.stringify(next)).catch(() => {});
  const N = notifications();
  if (!N) return;
  if ((await notifyPermission()) === 'granted') await place(N, next).catch(() => {});
}

/** True when the trial reminder is really scheduled on this phone (Plan only promises it then). */
export async function hasReminder(): Promise<boolean> {
  const N = notifications();
  if (!N) return false;
  const all = await N.getAllScheduledNotificationsAsync().catch(() => []);
  return all.some((n) => n.identifier === ID);
}

let started = false;
/** Once at launch: follows account changes, the Important updates switch and permission changes. */
export function startTrialReminders(): () => void {
  if (!notifications() || started) return () => {};
  started = true;
  let last: string | null = null;
  const follow = (a: Account | null, force = false) => {
    const key = a ? `${a.id}|${a.trial}|${a.willRenew}|${a.planExpiresAt}` : null;
    if (key === last && !force) return;
    last = key;
    void syncTrialReminder(a);
  };
  follow(useAccount.getState().account);
  const unsub = useAccount.subscribe((s) => follow(s.account));
  const unsubSettings = useStore.subscribe((s, prev) => {
    if (s.settings.accountAlerts !== prev.settings.accountAlerts) follow(useAccount.getState().account, true);
  });
  // Back from the phone's settings, notifications may have been allowed there.
  const app = AppState.addEventListener('change', (state) => {
    if (state === 'active') follow(useAccount.getState().account, true);
  });
  return () => {
    unsub();
    unsubSettings();
    app.remove();
    started = false;
  };
}
