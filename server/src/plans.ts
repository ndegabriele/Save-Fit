/**
 * Plans, allowances and store products. PLACEHOLDERS until the pricing plan is final:
 * change the numbers here (and the product ids in App Store Connect / Play Console / RevenueCat).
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
  monthly: { id: 'monthly', name: 'Save Fit Plus', conversions: num(process.env.PLUS_CONVERSIONS, 30), period: 'month' },
  // Yearly subscribers get the same monthly allowance, refilled on the same day each month.
  yearly: { id: 'yearly', name: 'Save Fit Plus', conversions: num(process.env.PLUS_CONVERSIONS, 30), period: 'month' },
};

/** RevenueCat entitlement that both subscriptions unlock. */
export const ENTITLEMENT = process.env.REVENUECAT_ENTITLEMENT || 'plus';

/** Store product id → plan. Same ids on the App Store and Google Play. */
export const SUBSCRIPTION_PRODUCTS: Record<string, Exclude<PlanId, 'free'>> = {
  'savefit.plus.monthly': 'monthly',
  'savefit.plus.yearly': 'yearly',
};

/** Store product id → conversions added. One-off (consumable) purchases that never expire. */
export const CREDIT_PACKS: Record<string, number> = {
  'savefit.credits.10': 10,
  'savefit.credits.25': 25,
};

/**
 * Google Play subscription ids come back as "productId:basePlanId"; App Store ids come back as is.
 */
export function planForProduct(productId: string | null | undefined): Exclude<PlanId, 'free'> | null {
  if (!productId) return null;
  return SUBSCRIPTION_PRODUCTS[productId] ?? SUBSCRIPTION_PRODUCTS[productId.split(':')[0] as string] ?? null;
}
