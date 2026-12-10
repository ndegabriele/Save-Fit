/**
 * Store prices in words for the paywall and packs: intro offer terms, percent off, price per workout.
 * No React Native imports, so plain Node tests can load it.
 */

/** A product as the paywall shows it. */
export interface Price {
  /** "€24.99" */
  price: string;
  /** First-period price when there's an introductory offer this person can still get: "€14.99". */
  introPrice?: string | null;
  /** "€2.08/mo" for the yearly plan. */
  perMonth?: string | null;
  /** True when it came from the App Store / Google Play. Never sell at a placeholder price. */
  fromStore?: boolean;
  /** 24.99, for sums (never parse the price string: "¥1,500" isn't 1.5). */
  amount?: number | null;
  /** ISO code, "EUR". */
  currency?: string | null;
  /** 14.99 */
  introAmount?: number | null;
  /** How long the intro price lasts and how it's paid, from the store. */
  intro?: { unit: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'; units: number; cycles: number } | null;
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

/** Percent off when the intro is one payment covering one full year (the yearly launch offer). */
export function introPercentOff(p: Price): number | null {
  if (!p.intro || p.intro.cycles !== 1 || p.intro.unit !== 'YEAR' || p.intro.units !== 1) return null;
  const full = p.amount ?? 0;
  const intro = p.introAmount ?? 0;
  return full > 0 && intro > 0 && intro < full ? Math.round((1 - intro / full) * 100) : null;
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
