import type { Block, BlockFormat, BlockKind, Category, Creator, Difficulty, Exercise } from './types';

export function clock(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

/** "0:07" for time counted up (workout clock, rep stopwatch): whole seconds done, so it reads 0:00 until a second has passed. */
export function stopwatch(totalSec: number): string {
  return clock(Math.floor(Math.max(0, totalSec)));
}

/** "45s", "1 min", "1 min 30s" */
export function shortDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return r ? `${m} min ${r}s` : `${m} min`;
}

export function creatorLine(creators: Creator[]): string {
  if (!creators.length) return 'Unknown coach';
  const names = creators.map((c) => c.name || c.handle || 'Coach');
  if (names.length <= 2) return names.join(' & ');
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
}

export const CATEGORY_LABEL: Record<Category, string> = {
  strength: 'Strength',
  hiit: 'HIIT',
  cardio: 'Cardio',
  mobility: 'Mobility',
  core: 'Core',
  mixed: 'Mixed',
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

export const BLOCK_LABEL: Record<BlockKind, string> = {
  warmup: 'Warm-up',
  main: 'Main set',
  circuit: 'Circuit',
  finisher: 'Finisher',
  cooldown: 'Cool-down',
};

/** One line under each part kind in Edit workout's part sheet. */
export const BLOCK_DETAIL: Record<BlockKind, string> = {
  warmup: 'Get warm and moving',
  main: 'The main work',
  circuit: 'Moves back to back, then repeat',
  finisher: 'A short, hard push at the end',
  cooldown: 'Slow down and stretch',
};

export const FORMAT_LABEL: Record<BlockFormat, string> = {
  amrap: 'AMRAP',
  emom: 'EMOM',
  for_time: 'For time',
  tabata: 'Tabata',
};

/**
 * The workout's timing for its home card, read from the timing each part is set to in Edit workout, so changing
 * it there changes the card: the first timed format ("AMRAP", "EMOM", "FOR TIME", "TABATA"), else the rounds of
 * the first part done more than once ("4 ROUNDS"), else "1 ROUND". Upper case.
 */
export function timingLabel(blocks: Pick<Block, 'format' | 'rounds'>[]): string {
  const timed = blocks.find((b) => b.format);
  if (timed?.format) return FORMAT_LABEL[timed.format].toUpperCase();
  const rounds = blocks.find((b) => b.rounds > 1)?.rounds ?? 1;
  return `${rounds} ${rounds === 1 ? 'ROUND' : 'ROUNDS'}`;
}

/** One line under each timing in Edit workout's part sheet ('none' = plain rounds). */
export const FORMAT_DETAIL: Record<BlockFormat | 'none', string> = {
  none: 'Set rounds with rest between',
  amrap: 'As many rounds as you can in the time',
  emom: 'A new round at the start of every minute',
  for_time: 'Finish the work as fast as you can',
  tabata: '20 s on, 10 s off, over and over',
};

/** "20 min", "90 s", "1 min 30 s". */
function minutes(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (!m) return `${s} s`;
  return s ? `${m} min ${s} s` : `${m} min`;
}

/**
 * What a part's round pill says. With a timed format: "AMRAP 20 min · about 8 rounds",
 * "EMOM 30 min · every 3 min", "For time · 20 min cap", "Tabata · 8 rounds". Null for a plain single round.
 */
export function roundsLabel(b: Pick<Block, 'rounds' | 'restBetweenRoundsSec' | 'format' | 'timeCapSec' | 'everySec'>): string | null {
  const rest = b.restBetweenRoundsSec ? ` · ${shortDuration(b.restBetweenRoundsSec)} rest` : '';
  switch (b.format) {
    case 'amrap':
      return `AMRAP${b.timeCapSec ? ` ${minutes(b.timeCapSec)}` : ''} · about ${plural(b.rounds, 'round')}`;
    case 'emom': {
      const every = b.everySec ?? 60;
      const total = b.timeCapSec ?? every * b.rounds;
      return `EMOM ${minutes(total)}${every !== 60 ? ` · every ${minutes(every)}` : ''}`;
    }
    case 'for_time':
      return `For time${b.timeCapSec ? ` · ${minutes(b.timeCapSec)} cap` : ''}${b.rounds > 1 ? ` · ${plural(b.rounds, 'round')}` : ''}`;
    case 'tabata':
      return `Tabata · ${plural(b.rounds, 'round')}`;
    default:
      return b.rounds > 1 ? `${plural(b.rounds, 'round')}${rest}` : null;
  }
}

/**
 * The live line over a timed part's rounds while it runs, with its clock as a gym clock shows it:
 * "AMRAP · 7:42 left · Round 3", "EMOM · 8:10 left", "Tabata · 2:40 left", "For time · 3:12 · 12:00 cap"
 * (For time counts up: the score is the time it took).
 */
export function partClockLabel(pc: { format: Block['format']; sec: number; countsUp: boolean; capSec: number | null }, lap: number): string {
  const time = pc.countsUp ? stopwatch(pc.sec) : `${clock(pc.sec)} left`;
  switch (pc.format) {
    case 'amrap':
      return `AMRAP · ${time} · Round ${lap}`;
    case 'emom':
      return `EMOM · ${time}`;
    case 'tabata':
      return `Tabata · ${time}`;
    case 'for_time':
      return `For time · ${time}${pc.capSec ? ` · ${clock(pc.capSec)} cap` : ''}`;
    default:
      return time;
  }
}

/** The clock in the row under a rep move: an EMOM's interval, an AMRAP's time left, For time's running time, else the time on the move. */
export function repClockText(p: { intervalLeft: number | null; partClock: { format: Block['format']; sec: number; countsUp: boolean } | null; repElapsed: number }): string {
  if (p.intervalLeft !== null) return `${clock(p.intervalLeft)} left`;
  if (p.partClock?.format === 'amrap' && !p.partClock.countsUp) return `${clock(p.partClock.sec)} left`;
  if (p.partClock?.format === 'for_time') return stopwatch(p.partClock.sec);
  return stopwatch(p.repElapsed);
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

/** "400 m", "1.5 km", "5 km". */
export function distanceLabel(m: number): string {
  if (m < 1000) return `${m} m`;
  const km = m / 1000;
  return `${Number.isInteger(km) ? km : km.toFixed(km < 10 ? 1 : 0)} km`;
}

/** The work part of an exercise on its own: "40s", "12 reps", "400 m". */
export function workLabel(e: Pick<Exercise, 'mode' | 'durationSec' | 'reps' | 'distanceM'>): string {
  return e.mode === 'time' ? shortDuration(e.durationSec) : e.mode === 'distance' ? distanceLabel(e.distanceM ?? 400) : `${e.reps} reps`;
}

/** "3 × 12 reps each side · 30s rest" */
export function exerciseMeta(e: Exercise): string {
  const work = workLabel(e);
  const sets = e.sets > 1 ? `${e.sets} × ${work}` : work;
  const side = e.perSide ? ' each side' : '';
  const rest = e.restSec ? ` · ${shortDuration(e.restSec)} rest` : '';
  return `${sets}${side}${rest}`;
}


/** "Mon 23 Nov" (with the year when it isn't this year). */
export function dateLabel(ts: number, now = Date.now()): string {
  const d = new Date(ts);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  return `${wd} ${d.getDate()} ${mo}${d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

/** "Today", "Yesterday", then dateLabel. */
export function dayLabel(ts: number, now = Date.now()): string {
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date(now)) - start(new Date(ts))) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return dateLabel(ts, now);
}

/** "18:05" on the 24-hour clock. */
export function timeOfDay(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "42s", "12 min", "1 h 05 min": for totals and session lengths. */
export function spentTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
