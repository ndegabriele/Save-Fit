import { Linking, Platform } from 'react-native';
import type { PurchasesStoreProduct } from 'react-native-purchases';
import { devPurchase, syncPurchases, useAccount, type Account } from './account';
import { CREDIT_PACKS, FALLBACK_PRICES, STORE_NAME, SUBSCRIPTIONS, type Price, type ProductId } from './plans';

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
let markConfigured: () => void = () => {};
/** Settles once RevenueCat knows the account (the paywall can open before the account has loaded). */
const configuredOnce = new Promise<void>((r) => (markConfigured = r));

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
    markConfigured();
  } catch (e) {
    console.warn('wodstash: RevenueCat setup failed', e);
  }
}

let products: Partial<Record<ProductId, PurchasesStoreProduct>> = {};

const UNITS = ['DAY', 'WEEK', 'MONTH', 'YEAR'] as const;
/** ISO 8601 period ("P1Y") → renewal word. */
const PERIODS: Record<string, Price['period']> = { W: 'week', M: 'month', Y: 'year' };

/**
 * Store prices in the buyer's currency. Placeholders (fromStore false) only where there's no store
 * (web preview, a build without a RevenueCat key): the paywall never sells at a placeholder price.
 */
export async function loadPrices(): Promise<Record<ProductId, Price>> {
  const P = sdk();
  if (!P) return { ...FALLBACK_PRICES };
  // A store build that can't reach the store yet: placeholders, marked unsellable.
  const out = Object.fromEntries(Object.entries(FALLBACK_PRICES).map(([id, p]) => [id, { ...p, fromStore: false }])) as Record<ProductId, Price>;
  if (!configuredFor) await Promise.race([configuredOnce, new Promise((r) => setTimeout(r, 6000))]);
  if (!configuredFor) return out;
  try {
    const [subs, packs] = await Promise.all([
      P.getProducts(SUBSCRIPTIONS, P.PRODUCT_CATEGORY.SUBSCRIPTION),
      P.getProducts(CREDIT_PACKS.map((c) => c.id), P.PRODUCT_CATEGORY.NON_SUBSCRIPTION),
    ]);
    // Apple: only show an intro price the person can still get (it's once per subscription group).
    // "Unknown" counts as not eligible, as RevenueCat advises; Apple still applies it at checkout if it's due.
    // Google Play only offers the intro to people who can have it, so its products are taken as they come.
    let eligible: Record<string, { status: number }> = {};
    const withIntro = subs.filter((p) => p.introPrice).map((p) => p.identifier);
    if (Platform.OS === 'ios' && withIntro.length) {
      eligible = await P.checkTrialOrIntroductoryPriceEligibility(withIntro).catch(() => ({}));
    }
    for (const p of [...subs, ...packs]) {
      // Google Play subscription ids come back as "id:base-plan".
      const id = p.identifier.split(':')[0] as ProductId;
      products[id] = p;
      const intro =
        p.introPrice && (Platform.OS !== 'ios' || eligible[p.identifier]?.status === P.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE) ? p.introPrice : null;
      const unit = UNITS.find((u) => u === intro?.periodUnit);
      out[id] = {
        price: p.priceString,
        amount: p.price,
        currency: p.currencyCode,
        introPrice: intro?.priceString ?? null,
        introAmount: intro?.price ?? null,
        intro: intro && unit ? { unit, units: intro.periodNumberOfUnits || 1, cycles: intro.cycles || 1 } : null,
        perMonth: p.pricePerMonthString ?? null,
        period: PERIODS[p.subscriptionPeriod?.slice(-1) ?? ''] ?? FALLBACK_PRICES[id]?.period ?? null,
        fromStore: true,
      };
    }
  } catch (e) {
    console.warn('wodstash: store prices unavailable', e);
  }
  return out;
}

/** bought: done. pending: waiting on a parent (Ask to Buy) or the bank; it lands by itself later. */
export type BuyResult = 'bought' | 'cancelled' | 'pending';

/** Words for the store's errors (the SDK's own messages are written for developers). */
function purchaseError(e: unknown): Error {
  const code = (e as { code?: string }).code;
  const C = sdk()?.PURCHASES_ERROR_CODE;
  switch (code) {
    case C?.NETWORK_ERROR:
    case C?.OFFLINE_CONNECTION_ERROR:
      return new Error('You’re offline. Nothing was charged; try again when you’re connected.');
    case C?.PURCHASE_NOT_ALLOWED_ERROR:
      return new Error('Purchases are turned off on this device (Screen Time or a restriction).');
    case C?.PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR:
      return new Error('That isn’t available in your country’s store right now.');
    case C?.PURCHASE_INVALID_ERROR:
      return new Error('The store couldn’t take the payment. Check your payment method in the store settings.');
    case C?.STORE_PROBLEM_ERROR:
      return new Error(`The ${STORE_NAME} had a problem. Nothing was charged; try again in a moment.`);
    default:
      return new Error('The purchase didn’t go through. Nothing was charged.');
  }
}

/**
 * Asks the server for the account until the purchase shows (the store, RevenueCat and our webhook can
 * take a few seconds). Returns the last account seen, or null when the server can't be reached.
 */
async function confirmPurchase(id: ProductId, before: Account | null): Promise<Account | null> {
  const isSub = SUBSCRIPTIONS.includes(id);
  let last: Account | null = null;
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1500 * i));
    last = await syncPurchases().catch(() => last);
    if (last && (isSub ? last.plan !== 'free' : last.credits > (before?.credits ?? 0))) return last;
  }
  return last;
}

/**
 * Buys a plan or a pack, then waits for the server to see it so the new numbers show at once.
 * `confirmed` false means the store took the money but our server hasn't caught up yet (it will, through
 * the webhook): say so instead of showing old numbers.
 */
export async function buy(id: ProductId, opts: { trial?: boolean } = {}): Promise<{ result: BuyResult; account: Account | null; confirmed: boolean }> {
  const P = sdk();
  if (!P) {
    // Test purchase on a dev server: `trial` mimics the store's free trial (3 days, trial allowance).
    if (useAccount.getState().account?.devPurchases) return { result: 'bought', account: await devPurchase(id, opts.trial), confirmed: true };
    throw new Error('Purchases aren’t set up in this build yet.');
  }
  const product = products[id] ?? (await loadPrices(), products[id]);
  if (!product) throw new Error('That isn’t available in the store right now. Try again later.');
  const before = useAccount.getState().account;
  try {
    await P.purchaseStoreProduct(product);
  } catch (e) {
    const err = e as { userCancelled?: boolean; code?: string };
    if (err.userCancelled) return { result: 'cancelled', account: null, confirmed: false };
    // Ask to Buy, or a payment the bank still has to approve: not an error, and not bought yet.
    if (err.code === P.PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return { result: 'pending', account: null, confirmed: false };
    // Already subscribed on this Apple ID / Google account (bought on another phone, or before a reinstall): bring it here.
    if (err.code === P.PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR) {
      const account = await restore().catch(() => null);
      return { result: 'bought', account, confirmed: Boolean(account && account.plan !== 'free') };
    }
    throw purchaseError(e);
  }
  const account = await confirmPurchase(id, before);
  const confirmed = Boolean(account && (SUBSCRIPTIONS.includes(id) ? account.plan !== 'free' : account.credits > (before?.credits ?? 0)));
  return { result: 'bought', account, confirmed };
}

/**
 * After this phone switches to another account (signed in with an Apple ID that already had one):
 * hands this phone's store purchases to that account, so a plan bought while anonymous isn't left behind.
 * No prompt: it re-sends the receipt RevenueCat already has.
 */
export async function carryPurchasesTo(accountId: string): Promise<void> {
  const P = sdk();
  if (!P) return;
  await identify(accountId);
  await P.syncPurchases().catch((e) => console.warn('wodstash: purchase sync after sign-in failed', e));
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
