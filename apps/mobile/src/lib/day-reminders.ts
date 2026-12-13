import type { Plan } from './plan';

/**
 * The rules for workout-day reminders, kept free of React Native so they can be tested.
 *
 * One notification per day that has planned workouts (never one per workout, so a busy day is still one
 * buzz). It comes at the person's reminder time (Settings, 08:00 by default) or an hour before the day's
 * first workout when that starts earlier, and never at night. A day whose reminder time has already passed
 * gets none (the person just planned it, they know), and a workout already played that day is left out.
 */

/** Days ahead to schedule. iOS keeps at most 64 pending notifications per app; this leaves room. */
export const REMINDER_DAYS = 14;
/** Earliest a reminder may come: 05:00, the calendar's first hour. */
export const EARLIEST_REMINDER = 5 * 60;
/** How far before an early workout the reminder comes. */
export const LEAD_MINUTES = 60;
/** Reminder time choices in Settings. */
export const REMINDER_MIN = 5 * 60;
export const REMINDER_MAX = 12 * 60;
export const REMINDER_STEP = 30;

export interface DayReminder {
  /** "YYYY-MM-DD". */
  date: string;
  /** When it fires, ms. */
  at: number;
  title: string;
  body: string;
  /** The workout page for a single workout; Home for several. */
  url: string;
}

// Same as plan.ts's dateKey / formatTime; repeated (not imported) so the node tests can load this file alone.
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

export const reminderId = (date: string) => `wodstash-day-${date}`;
export const isDayReminderId = (id: string) => id.startsWith('wodstash-day-');

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function dayReminders(input: {
  plans: Plan[];
  /** Workout id → title, for workouts that still exist and are ready to play. */
  titles: Map<string, string>;
  /** `${workoutId}|${date}` for workouts already played on that day. */
  played: Set<string>;
  now: number;
  /** Minutes after midnight, from Settings. */
  remindAt: number;
  days?: number;
}): DayReminder[] {
  const { plans, titles, played, now, remindAt, days = REMINDER_DAYS } = input;
  const today = new Date(now);
  const out: DayReminder[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const date = dayKey(day);
    const due = plans
      .filter((p) => p.date === date && titles.has(p.workoutId) && !played.has(`${p.workoutId}|${date}`))
      .sort((a, b) => a.minutes - b.minutes);
    const first = due[0];
    if (!first) continue;
    const minutes = Math.max(EARLIEST_REMINDER, Math.min(remindAt, first.minutes - LEAD_MINUTES));
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60).getTime();
    if (at <= now) continue;
    // The same workout planned twice in a day reads once, at its first time.
    const seen = new Set<string>();
    const items = due.filter((p) => (seen.has(p.workoutId) ? false : (seen.add(p.workoutId), true)));
    const name = (p: Plan) => titles.get(p.workoutId) ?? 'Workout';
    if (items.length === 1) {
      out.push({ date, at, title: `Today: ${name(first)}`, body: `Planned for ${clock(first.minutes)}. Tap to get ready.`, url: `/workout/${first.workoutId}` });
    } else {
      const shown = items.slice(0, 3).map((p) => `${name(p)} at ${clock(p.minutes)}`);
      const more = items.length - shown.length;
      out.push({
        date,
        at,
        title: `${items.length} workouts today`,
        body: more > 0 ? `${shown.join(', ')} and ${more} more.` : `${list(shown)}.`,
        url: '/',
      });
    }
  }
  return out;
}
