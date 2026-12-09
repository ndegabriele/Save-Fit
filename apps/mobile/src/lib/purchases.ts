import { Linking, Platform } from 'react-native';
import type { PurchasesStoreProduct } from 'react-native-purchases';
import { devPurchase, syncPurchases, useAccount, type Account } from './account';
import { CREDIT_PACKS, FALLBACK_PRICES, SUBSCRIPTIONS, type Price, type ProductId } from './plans';

/**
 * In-app purchases through RevenueCat, which handles the App Store and Google Play with one API,
 * validates receipts and tells our server (webhook) what each account owns.
 *
 * The public SDK keys go in apps/mobile/.env (they're safe to ship):
 *   EXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_...      EXPO_PUBLIC_REVENUECAT_ANDROID_KEY=goog_...
 * A RevenueCat "Test Store" key (test_...) works before App Store Connect is set up.
 * Without a key the paywall shows placeholder prices, and buying works only against a dev server
 * with BILLING_DEV_PURCHASES=on (labelled "Test purchase").
 */
const KEY = Platform.select({ ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY, android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY }) ?? '';

type PurchasesModule = typeof import('react-native-purchases').default;
let Purchases: PurchasesModule | null = null;
let configuredFor: string | null = null;

function sdk(): PurchasesModule | null {
  if (Platform.OS === 'web' || !KEY) return null;
  if (!Purchases) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      Purchases = (require('react-native-purchases') as { default: PurchasesModule }).default;
    } catch {
      return null;
    }
  }
  return Purchases;
}

/** True when real store purchases are possible in this build. */
export const storeAvailable = () => Boolean(sdk());

/** Points RevenueCat at the server account (its id is the RevenueCat app user id). Safe to call on every account change. */
export async function identify(accountId: string): Promise<void> {
  const P = sdk();
  if (!P || configuredFor === accountId) return;
  try {
    if (!configuredFor) P.configure({ apiKey: KEY, appUserID: accountId });
    else await P.logIn(accountId);
    configuredFor = accountId;
  } catch (e) {
    console.warn('Save Fit: RevenueCat setup failed', e);
  }
}

let products: Partial<Record<ProductId, PurchasesStoreProduct>> = {};

/** Store prices in the buyer's currency, falling back to the placeholders. */
export async function loadPrices(): Promise<Record<ProductId, Price>> {
  const P = sdk();
  const out = { ...FALLBACK_PRICES };
  if (!P || !configuredFor) return out;
  try {
    const [subs, packs] = await Promise.all([
      P.getProducts(SUBSCRIPTIONS, P.PRODUCT_CATEGORY.SUBSCRIPTION),
      P.getProducts(CREDIT_PACKS.map((c) => c.id), P.PRODUCT_CATEGORY.NON_SUBSCRIPTION),
    ]);
    for (const p of [...subs, ...packs]) {
      // Google Play subscription ids come back as "id:base-plan".
      const id = p.identifier.split(':')[0] as ProductId;
      products[id] = p;
      out[id] = { price: p.priceString, introPrice: p.introPrice?.priceString ?? null, perMonth: p.pricePerMonthString ?? null };
    }
  } catch (e) {
    console.warn('Save Fit: store prices unavailable', e);
  }
  return out;
}

export type BuyResult = 'bought' | 'cancelled';

/** Buys a plan or a pack, then has the server re-check purchases so the new numbers show at once. */
export async function buy(id: ProductId): Promise<{ result: BuyResult; account: Account | null }> {
  const P = sdk();
  if (!P) {
    if (useAccount.getState().account?.devPurchases) return { result: 'bought', account: await devPurchase(id) };
    throw new Error('Purchases aren’t set up in this build yet.');
  }
  const product = products[id] ?? (await loadPrices(), products[id]);
  if (!product) throw new Error('That isn’t available in the store right now. Try again later.');
  try {
    await P.purchaseStoreProduct(product);
  } catch (e) {
    if ((e as { userCancelled?: boolean }).userCancelled) return { result: 'cancelled', account: null };
    throw new Error((e as Error).message || 'The purchase didn’t go through.');
  }
  // The webhook updates the server too; this makes it immediate. A failed sync isn't a failed purchase.
  const account = await syncPurchases().catch(() => null);
  return { result: 'bought', account };
}

/** Restore purchases: asks the store for everything this Apple ID / Google account bought. */
export async function restore(): Promise<Account> {
  const P = sdk();
  if (P) await P.restorePurchases();
  return syncPurchases();
}

/** Opens the store's own subscription page (change plan, cancel). */
export async function manageSubscription(): Promise<void> {
  const P = sdk();
  if (P && Platform.OS === 'ios') {
    try {
      return await P.showManageSubscriptions();
    } catch {}
  }
  await Linking.openURL(Platform.OS === 'android' ? 'https://play.google.com/store/account/subscriptions' : 'https://apps.apple.com/account/subscriptions');
}
