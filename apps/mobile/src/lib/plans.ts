import { Platform } from 'react-native';

/**
 * What the paywall sells: yearly €39.99 and monthly €4.99, both with a 3-day free trial
 * (an introductory offer set up in App Store Connect / Play Console), plus one-off packs.
 * Real prices always come from the App Store / Google Play (in the buyer's currency); the prices
 * here only show when the store can't be reached (web preview, a build without a RevenueCat key).
 * Allowances (how many conversions) come from the server, so they aren't repeated here.
 * Product ids must match server/src/plans.ts, App Store Connect, Play Console and RevenueCat.
 */

export const PRODUCTS = {
  yearly: 'wodapp.plus.yearly',
  monthly: 'wodapp.plus.monthly',
  credits10: 'wodapp.credits.10',
  credits25: 'wodapp.credits.25',
} as const;

export type ProductId = (typeof PRODUCTS)[keyof typeof PRODUCTS];

export const SUBSCRIPTIONS: ProductId[] = [PRODUCTS.yearly, PRODUCTS.monthly];

export const CREDIT_PACKS: { id: ProductId; conversions: number }[] = [
  { id: PRODUCTS.credits10, conversions: 10 },
  { id: PRODUCTS.credits25, conversions: 25 },
];

export { eachPrice, introSpan, introTerms, isFreeTrial, renewalTerms, trialDays, trialTimeline, yearlySaving, type Price } from './price-terms';
import type { Price } from './price-terms';

const TRIAL = { unit: 'DAY', units: 3, cycles: 1 } as const;

export const FALLBACK_PRICES: Record<ProductId, Price> = {
  [PRODUCTS.yearly]: { price: '€39.99', introPrice: '€0.00', perMonth: '€3.33/mo', amount: 39.99, introAmount: 0, currency: 'EUR', intro: TRIAL, period: 'year' },
  [PRODUCTS.monthly]: { price: '€4.99', introPrice: '€0.00', amount: 4.99, introAmount: 0, currency: 'EUR', intro: TRIAL, period: 'month' },
  [PRODUCTS.credits10]: { price: '€2.99', amount: 2.99, currency: 'EUR' },
  [PRODUCTS.credits25]: { price: '€5.99', amount: 5.99, currency: 'EUR' },
};

/** Paywall links. Apple needs both on any screen that sells a subscription. */
export const TERMS_URL = process.env.EXPO_PUBLIC_TERMS_URL || 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL || 'https://wod-api.fly.dev/privacy';

/** Where subscriptions are managed on this phone. */
export const STORE_NAME = Platform.OS === 'android' ? 'Google Play' : 'App Store';
