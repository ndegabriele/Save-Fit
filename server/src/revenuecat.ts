import { addCredits, getAccount, save, setPlan, type Account } from './accounts.ts';
import { CREDIT_PACKS, ENTITLEMENT, planForProduct } from './plans.ts';

/**
 * RevenueCat is the source of truth for purchases (App Store and Google Play). The server learns
 * about them two ways, both ending in the same account update:
 * - the webhook (RevenueCat calls us on every purchase, renewal, cancellation, expiry);
 * - a sync the app asks for right after a purchase or restore (we call RevenueCat's REST API).
 */

/** Secret API key (RevenueCat → Project settings → API keys → secret key). Never ship it in the app. */
const SECRET = process.env.REVENUECAT_SECRET_KEY || '';
/** The value RevenueCat sends in the webhook's Authorization header (set it in RevenueCat → Integrations → Webhooks). */
export const WEBHOOK_AUTH = process.env.REVENUECAT_WEBHOOK_AUTH || '';

export const revenueCatConfigured = () => Boolean(SECRET);

interface Subscriber {
  entitlements?: Record<string, { expires_date: string | null; product_identifier: string }>;
  subscriptions?: Record<string, { expires_date: string | null; unsubscribe_detected_at: string | null; refunded_at?: string | null }>;
  non_subscriptions?: Record<string, { id: string; store_transaction_id?: string | null }[]>;
}

async function fetchSubscriber(appUserId: string): Promise<Subscriber> {
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`, {
    headers: { Authorization: `Bearer ${SECRET}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`RevenueCat: ${res.status}`);
  return ((await res.json()) as { subscriber: Subscriber }).subscriber;
}

/** Applies a RevenueCat subscriber record to an account. Exported for tests. */
export function applySubscriber(a: Account, sub: Subscriber, now = Date.now()) {
  const ent = sub.entitlements?.[ENTITLEMENT];
  const expires = ent?.expires_date ? Date.parse(ent.expires_date) : null;
  const plan = planForProduct(ent?.product_identifier);
  if (ent && plan && (expires == null || expires > now)) {
    const s = sub.subscriptions?.[ent.product_identifier];
    setPlan(a, plan, expires, now, { willRenew: !s?.unsubscribe_detected_at, source: 'store' });
  } else if (a.planSource !== 'dev') {
    setPlan(a, 'free', null, now);
  }
  for (const [product, purchases] of Object.entries(sub.non_subscriptions ?? {})) {
    const amount = CREDIT_PACKS[product];
    if (!amount) continue;
    for (const p of purchases) addCredits(a, p.store_transaction_id || p.id, amount);
  }
}

/** Pulls the latest purchases for an account from RevenueCat. No-op without a secret key. */
export async function syncAccount(a: Account): Promise<boolean> {
  if (!SECRET) return false;
  applySubscriber(a, await fetchSubscriber(a.id));
  await save();
  return true;
}

interface WebhookEvent {
  id?: string;
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  transferred_to?: string[];
  product_id?: string;
  expiration_at_ms?: number | null;
  transaction_id?: string;
}

/**
 * Handles one webhook event. With a secret key every event becomes a full sync of the accounts it
 * names (simplest and never out of order); without one the event itself is applied.
 */
export async function handleWebhook(event: WebhookEvent, now = Date.now()): Promise<number> {
  const ids = new Set([event.app_user_id, event.original_app_user_id, ...(event.aliases ?? []), ...(event.transferred_to ?? [])].filter(Boolean) as string[]);
  let touched = 0;
  for (const id of ids) {
    const a = await getAccount(id);
    if (!a) continue;
    touched++;
    if (SECRET) {
      await syncAccount(a);
      continue;
    }
    const plan = planForProduct(event.product_id);
    switch (event.type) {
      case 'INITIAL_PURCHASE':
      case 'RENEWAL':
      case 'PRODUCT_CHANGE':
      case 'UNCANCELLATION':
        if (plan) setPlan(a, plan, event.expiration_at_ms ?? null, now, { willRenew: true });
        break;
      case 'CANCELLATION':
        // Still paid up until it expires.
        if (plan) setPlan(a, plan, event.expiration_at_ms ?? a.planExpiresAt ?? null, now, { willRenew: false });
        break;
      case 'EXPIRATION':
        setPlan(a, 'free', null, now);
        break;
      case 'NON_RENEWING_PURCHASE': {
        const amount = CREDIT_PACKS[event.product_id ?? ''];
        if (amount) addCredits(a, event.transaction_id || event.id || `${now}`, amount);
        break;
      }
    }
    await save();
  }
  return touched;
}
