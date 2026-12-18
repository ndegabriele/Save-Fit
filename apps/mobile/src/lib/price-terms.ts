/**
 * Store prices in words for the paywall and packs: intro offer terms, percent off, price per workout.
 * No React Native imports, so plain Node tests can load it.
 */

/** A product as the paywall shows it. */
export interface Price {
  /** "€39.99" */
  price: string;
  /** First-period price when there's an introductory offer this person can still get: "€0.00" for a free trial. */
  introPrice?: string | null;
  /** "€2.08/mo" for the yearly plan. */
  perMonth?: string | null;
  /** True when it came from the App Store / Google Play. Never sell at a placeholder price. */
  fromStore?: boolean;
  /** 39.99, for sums (never parse the price string: "¥1,500" isn't 1.5). */
  amount?: number | null;
  /** ISO code, "EUR". */
  currency?: string | null;
  /** 0 for a free trial. */
  introAmount?: number | null;
  /** How long the intro price lasts and how it's paid, from the store. A free trial is an intro at 0. */
  intro?: { unit: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'; units: number; cycles: number } | null;
  /** How often it renews: "year" for the yearly plan. */
  period?: 'week' | 'month' | 'year' | null;
}

const UNIT_WORD = { DAY: 'day', WEEK: 'week', MONTH: 'month', YEAR: 'year' } as const;

/** "first year", "first 3 months". */
export function introSpan(p: Price): string | null {
  if (!p.intro) return null;
  const n = p.intro.units * p.intro.cycles;
  const word = UNIT_WORD[p.intro.unit] ?? 'period';
  return n === 1 ? `first ${word}` : `first ${n} ${word}s`;
}

/**
 * The intro offer in words, for the renewal line: "€14.99 for the first year" (paid once) or
 * "€0.99 a month for the first 3 months" (paid each period). Null without an offer.
 */
export function introTerms(p: Price): string | null {
  const span = introSpan(p);
  if (!p.introPrice || !span || !p.intro) return null;
  return p.intro.cycles > 1 ? `${p.introPrice} a ${UNIT_WORD[p.intro.unit]} for the ${span}` : `${p.introPrice} for the ${span}`;
}

/** True when the intro offer is a free trial this person can still get. */
export const isFreeTrial = (p: Price): boolean => Boolean(p.intro && p.introPrice && p.introAmount === 0);

/** Length of the free trial in days (3), or null without one. Months count as 30 days. */
export function trialDays(p: Price): number | null {
  if (!isFreeTrial(p) || !p.intro) return null;
  const per = { DAY: 1, WEEK: 7, MONTH: 30, YEAR: 365 }[p.intro.unit] ?? 1;
  return p.intro.units * p.intro.cycles * per;
}

/**
 * What the person pays and when, for the line above Terms: "Free for 3 days, then €39.99 a year."
 * Apple wants this right by the buy button (3.1.2): price, period, and what happens after the offer.
 */
export function renewalTerms(p: Price): string {
  const every = p.period ? `${p.price} a ${p.period}` : p.price;
  const days = trialDays(p);
  if (days) return `Free for ${days} ${days === 1 ? 'day' : 'days'}, then ${every}.`;
  const intro = introTerms(p);
  return intro ? `${intro}, then ${every}.` : `${every}.`;
}

/** Percent the yearly plan saves against twelve monthly payments, from the store numbers (33 for 39.99 vs 4.99). */
export function yearlySaving(yearly: Price, monthly: Price): number | null {
  const y = yearly.amount ?? 0;
  const m = monthly.amount ?? 0;
  if (!(y > 0 && m > 0) || (yearly.currency && monthly.currency && yearly.currency !== monthly.currency)) return null;
  const off = Math.floor((1 - y / (m * 12)) * 100);
  return off > 0 ? off : null;
}

const HOUR = 3_600_000;

/**
 * When the free trial ends and when to remind the person, for the trial screen and the notification.
 * The reminder goes out a little over a day before the end (Apple's terms say to cancel at least
 * 24 hours before), moved earlier into waking hours (9:00 to 21:00 local) so it never arrives at night.
 * remindAt is null when the trial is too short for that.
 */
export function trialTimeline(days: number, now = Date.now()): { endsAt: number; remindAt: number | null } {
  const endsAt = now + days * 24 * HOUR;
  return { endsAt, remindAt: reminderTime(endsAt, now) };
}

export function reminderTime(endsAt: number, now = Date.now()): number | null {
  const d = new Date(endsAt - 26 * HOUR);
  if (d.getHours() >= 21) d.setHours(20, 0, 0, 0);
  else if (d.getHours() < 9) {
    d.setDate(d.getDate() - 1);
    d.setHours(20, 0, 0, 0);
  }
  return d.getTime() > now + 60_000 ? d.getTime() : null;
}

/** "€0.30 each" for a pack, in the store's currency. Null when the store didn't give numbers. */
export function eachPrice(p: Price, count: number): string | null {
  if (!(p.amount && p.amount > 0) || !p.currency || count <= 0) return null;
  try {
    return `${new Intl.NumberFormat(undefined, { style: 'currency', currency: p.currency }).format(p.amount / count)} each`;
  } catch {
    return null;
  }
}

/** Days between two moments on the phone's calendar (0 = the same day). */
function calendarDays(from: number, to: number): number {
  const day = (ms: number) => {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  return Math.round((day(to) - day(from)) / (24 * HOUR));
}

/**
 * The trial reminder's title, true for the day it arrives: an evening reminder two days before
 * the end says the weekday, not "tomorrow".
 */
export function trialEndingTitle(remindAt: number, endsAt: number): string {
  const days = calendarDays(remindAt, endsAt);
  if (days <= 0) return 'Your free trial ends today';
  if (days === 1) return 'Your free trial ends tomorrow';
  return `Your free trial ends on ${new Date(endsAt).toLocaleDateString(undefined, { weekday: 'long' })}`;
}

/** The last moment to cancel without being charged (Apple: at least 24 hours before the trial ends). */
export const cancelBy = (endsAt: number) => endsAt - 24 * HOUR;
