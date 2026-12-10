import { Platform } from 'react-native';

/**
 * What the paywall sells. PLACEHOLDERS until the pricing plan is final.
 * Real prices always come from the App Store / Google Play (in the buyer's currency); the prices
 * here only show when the store can't be reached (web preview, a build without a RevenueCat key).
 * Allowances (how many conversions) come from the server, so they aren't repeated here.
 * Product ids must match server/src/plans.ts, App Store Connect, Play Console and RevenueCat.
 */

export const PRODUCTS = {
  yearly: 'savefit.plus.yearly',
  monthly: 'savefit.plus.monthly',
  credits10: 'savefit.credits.10',
  credits25: 'savefit.credits.25',
} as const;

export type ProductId = (typeof PRODUCTS)[keyof typeof PRODUCTS];

export const SUBSCRIPTIONS: ProductId[] = [PRODUCTS.yearly, PRODUCTS.monthly];

export const CREDIT_PACKS: { id: ProductId; conversions: number }[] = [
  { id: PRODUCTS.credits10, conversions: 10 },
  { id: PRODUCTS.credits25, conversions: 25 },
];

/** A product as the paywall shows it. */
export interface Price {
  /** "€24.99" */
  price: string;
  /** First-period price when there's an introductory offer: "€14.99". */
  introPrice?: string | null;
  /** "€2.08/mo" for the yearly plan. */
  perMonth?: string | null;
}

export const FALLBACK_PRICES: Record<ProductId, Price> = {
  [PRODUCTS.yearly]: { price: '€24.99', introPrice: '€14.99', perMonth: '€1.25/mo' },
  [PRODUCTS.monthly]: { price: '€4.99' },
  [PRODUCTS.credits10]: { price: '€2.99' },
  [PRODUCTS.credits25]: { price: '€5.99' },
};

/** Paywall links. Apple needs both on any screen that sells a subscription. */
export const TERMS_URL = process.env.EXPO_PUBLIC_TERMS_URL || 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL || 'https://wod-api.fly.dev/privacy';

/** Where subscriptions are managed on this phone. */
export const STORE_NAME = Platform.OS === 'android' ? 'Google Play' : 'App Store';
