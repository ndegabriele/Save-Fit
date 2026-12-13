import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayReminders, isDayReminderId, reminderId, REMINDER_DAYS } from '../day-reminders.ts';

const titles = new Map([
  ['a', 'Leg burner'],
  ['b', 'Core 15'],
  ['c', 'Mobility'],
  ['d', 'Upper push'],
]);
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const plan = (id, workoutId, date, minutes) => ({ id, workoutId, date, minutes });
const base = { titles, played: new Set(), remindAt: 8 * 60 };

test('one reminder for a day with one workout, at the chosen time, opening that workout', () => {
  const [r, ...rest] = dayReminders({ ...base, plans: [plan('1', 'a', '2026-12-14', 18 * 60)], now: at(13, 21) });
  assert.equal(rest.length, 0);
  assert.equal(r.date, '2026-12-14');
  assert.equal(r.at, at(14, 8));
  assert.equal(r.title, 'Today: Leg burner');
  assert.equal(r.body, 'Planned for 18:00. Tap to get ready.');
  assert.equal(r.url, '/workout/a');
});

test('an early workout moves the reminder to an hour before, never before 05:00', () => {
  const [early] = dayReminders({ ...base, plans: [plan('1', 'a', '2026-12-14', 7 * 60 + 30)], now: at(13, 21) });
  assert.equal(early.at, at(14, 6, 30));
  const [dawn] = dayReminders({ ...base, plans: [plan('1', 'a', '2026-12-14', 5 * 60 + 30)], now: at(13, 21) });
  assert.equal(dawn.at, at(14, 5));
});

test('a busy day is one reminder listing the workouts in time order, opening Home', () => {
  const plans = [plan('1', 'b', '2026-12-14', 18 * 60), plan('2', 'a', '2026-12-14', 12 * 60), plan('3', 'a', '2026-12-14', 19 * 60)];
  const [r] = dayReminders({ ...base, plans, now: at(13, 21) });
  assert.equal(r.title, '2 workouts today');
  assert.equal(r.body, 'Leg burner at 12:00 and Core 15 at 18:00.');
  assert.equal(r.url, '/');
  const four = ['a', 'b', 'c', 'd'].map((w, i) => plan(String(i), w, '2026-12-14', (9 + i) * 60));
  assert.equal(dayReminders({ ...base, plans: four, now: at(13, 21) })[0].body, 'Leg burner at 09:00, Core 15 at 10:00, Mobility at 11:00 and 1 more.');
});

test('no reminder once its time has passed, for deleted workouts, or for one already played that day', () => {
  const plans = [plan('1', 'a', '2026-12-13', 18 * 60)];
  assert.equal(dayReminders({ ...base, plans, now: at(13, 9) }).length, 0);
  assert.equal(dayReminders({ ...base, plans, now: at(13, 7) }).length, 1);
  assert.equal(dayReminders({ ...base, plans: [plan('1', 'gone', '2026-12-14', 600)], now: at(13, 7) }).length, 0);
  assert.equal(dayReminders({ ...base, plans, played: new Set(['a|2026-12-13']), now: at(13, 7) }).length, 0);
});

test('only the next 14 days are scheduled, with stable ids per day', () => {
  const plans = Array.from({ length: 30 }, (_, i) => plan(String(i), 'a', `2027-01-${String(i + 1).padStart(2, '0')}`, 600));
  const out = dayReminders({ ...base, plans, now: new Date(2026, 11, 31, 22).getTime() });
  assert.equal(out.length, REMINDER_DAYS - 1);
  assert.equal(out[0].date, '2027-01-01');
  assert.equal(reminderId('2027-01-01'), 'wodstash-day-2027-01-01');
  assert.ok(isDayReminderId(reminderId('2027-01-01')));
  assert.ok(!isDayReminderId('wodstash-trial-ending'));
});
