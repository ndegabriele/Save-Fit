/**
 * Plans, allowances and store products. Prices live in App Store Connect / Play Console (yearly 39.99,
 * monthly 4.99, both with a 3-day free trial); the allowances are here.
 * The app reads allowances from the server, so changing them here needs no app update.
 */

export type PlanId = 'free' | 'monthly' | 'yearly';

export interface Plan {
  id: PlanId;
  /** What the app calls it. */
  name: string;
  /** Conversions (imports) included in each period. */
  conversions: number;
  /** How often the allowance refills. */
  period: 'week' | 'month';
}

const num = (v: string | undefined, fallback: number) => (v && Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : fallback);

export const PLANS: Record<PlanId, Plan> = {
  free: { id: 'free', name: 'Free', conversions: num(process.env.FREE_CONVERSIONS, 1), period: 'week' },
  monthly: { id: 'monthly', name: 'wodstash plus', conversions: num(process.env.PLUS_CONVERSIONS, 20), period: 'month' },
  // Yearly subscribers get the same monthly allowance, refilled on the same day each month.
  yearly: { id: 'yearly', name: 'wodstash plus', conversions: num(process.env.PLUS_CONVERSIONS, 20), period: 'month' },
};

/**
 * Workouts a free trial includes (TRIAL_CONVERSIONS). A trial is free to start and easy to cancel, so it
 * gets a smaller allowance than a paid month; the full monthly allowance starts with the first payment.
 */
export const TRIAL_CONVERSIONS = num(process.env.TRIAL_CONVERSIONS, 5);

/** RevenueCat entitlement that both subscriptions unlock. */
export const ENTITLEMENT = process.env.REVENUECAT_ENTITLEMENT || 'plus';

/** Store product id → plan. Same ids on the App Store and Google Play. */
export const SUBSCRIPTION_PRODUCTS: Record<string, Exclude<PlanId, 'free'>> = {
  'wodapp.plus.monthly': 'monthly',
  'wodapp.plus.yearly': 'yearly',
};

/** Store product id → conversions added. One-off (consumable) purchases that never expire. */
export const CREDIT_PACKS: Record<string, number> = {
  'wodapp.credits.10': 10,
  'wodapp.credits.25': 25,
};

/**
 * Google Play subscription ids come back as "productId:basePlanId"; App Store ids come back as is.
 */
export function planForProduct(productId: string | null | undefined): Exclude<PlanId, 'free'> | null {
  if (!productId) return null;
  return SUBSCRIPTION_PRODUCTS[productId] ?? SUBSCRIPTION_PRODUCTS[productId.split(':')[0] as string] ?? null;
}
