import { AppState } from 'react-native';
import { dateKey } from './plan';
import { dayReminders, isDayReminderId, reminderId } from './day-reminders';
import { askToNotify, notifications, notifyPermission, scheduledIds, scheduleAt } from './notifications';
import { useStore } from './store';

/**
 * Keeps the phone's scheduled workout-day reminders in step with the calendar (rules in day-reminders.ts).
 * Rescheduled whenever plans, workout names, played workouts or the settings change (also when synced
 * from another device), and when the app comes back to the foreground, which rolls the 14-day window on.
 */

let running: Promise<void> | null = null;
let again = false;

async function sync(): Promise<void> {
  const N = notifications();
  if (!N) return;
  const { plans, workouts, sessions, settings } = useStore.getState();
  const on = settings.workoutReminders && (await notifyPermission()) === 'granted';
  const titles = new Map(workouts.filter((w) => w.status === 'ready').map((w) => [w.id, w.title] as const));
  const played = new Set(sessions.map((s) => `${s.workoutId}|${dateKey(new Date(s.startedAt))}`));
  const wanted = on ? dayReminders({ plans, titles, played, now: Date.now(), remindAt: settings.reminderMinutes }) : [];
  const keep = new Set(wanted.map((r) => reminderId(r.date)));
  for (const id of await scheduledIds(N)) {
    if (isDayReminderId(id) && !keep.has(id)) await N.cancelScheduledNotificationAsync(id).catch(() => {});
  }
  for (const r of wanted) {
    await scheduleAt(N, 'workouts', reminderId(r.date), r.at, { title: r.title, body: r.body, url: r.url }).catch((e) =>
      console.warn('wodstash: workout reminder not set', e),
    );
  }
}

/** Reschedules now; calls made while one is running fold into one more pass. */
export function syncWorkoutReminders(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = sync()
    .catch((e) => console.warn('wodstash: workout reminders', e))
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        void syncWorkoutReminders();
      }
    });
  return running;
}

/**
 * Right after the person plans a workout: the moment asking to notify makes sense. Asks only while
 * reminders are on and the phone hasn't been asked before; never nags after a no.
 */
export function askForWorkoutReminders(): void {
  // After the sheet has closed, so the system dialog doesn't land on a moving screen.
  setTimeout(() => void ask(), 600);
}

async function ask(): Promise<void> {
  if (!useStore.getState().settings.workoutReminders) return;
  if ((await notifyPermission()) !== 'undetermined') return;
  if (await askToNotify()) void syncWorkoutReminders();
}

/** Once at launch (after the library has loaded). */
export function startWorkoutReminders(): () => void {
  if (!notifications()) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void syncWorkoutReminders(), 800);
  };
  void syncWorkoutReminders();
  const unsub = useStore.subscribe((s, prev) => {
    if (
      s.plans !== prev.plans ||
      s.workouts !== prev.workouts ||
      s.sessions !== prev.sessions ||
      s.settings.workoutReminders !== prev.settings.workoutReminders ||
      s.settings.reminderMinutes !== prev.settings.reminderMinutes
    )
      soon();
  });
  const app = AppState.addEventListener('change', (state) => {
    if (state === 'active') soon();
  });
  return () => {
    if (timer) clearTimeout(timer);
    unsub();
    app.remove();
  };
}
