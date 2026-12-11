import { create } from 'zustand';
import { ApiError, apiUrl, headers, json, request } from './api';
import { kv } from './kv';
import { loadSession, setSession } from './session';

/**
 * The person's wodstash account: their plan, this period's conversions and bought credits.
 *
 * Every install gets an anonymous account on first launch, so nobody has to sign in to use the app.
 * Sign in with Apple is optional: it lets the plan and credits follow the person to another phone.
 * The server owns the numbers; the app shows the last copy it saw (cached for offline launches).
 */
export interface Account {
  id: string;
  name: string | null;
  email: string | null;
  signedIn: boolean;
  plan: 'free' | 'monthly' | 'yearly';
  planName: string;
  planExpiresAt: number | null;
  willRenew: boolean | null;
  /** In the store's free trial: planExpiresAt is when it ends and the first payment is taken (unless cancelled). */
  trial?: boolean;
  planSource: 'store' | 'dev' | null;
  /** Conversions included each period. */
  allowance: number;
  period: 'week' | 'month';
  used: number;
  remaining: number;
  /** When the allowance refills (ms). */
  resetsAt: number;
  /** Bought conversions, used after the allowance. */
  credits: number;
  /** Conversions a month on wodstash plus (for the paywall). */
  plusAllowance: number;
  /** Workouts the free trial includes (for the paywall and the trial screen). */
  trialAllowance?: number;
  /** The server refuses imports past the allowance (BILLING=on). */
  billing: boolean;
  /** The server accepts test purchases without a store. */
  devPurchases: boolean;
}

interface AccountState {
  account: Account | null;
  /** Couldn't reach the server the last time we asked. */
  offline: boolean;
}

const CACHE = 'wodstash-account';

export const useAccount = create<AccountState>(() => ({ account: null, offline: false }));

export function setAccount(account: Account) {
  useAccount.setState({ account, offline: false });
  void kv.setItem(CACHE, JSON.stringify(account)).catch(() => {});
}

function base(): string {
  const url = apiUrl();
  if (!url) throw new Error('No server configured. Add the server address in Settings.');
  return url;
}

async function register(): Promise<Account> {
  const res = await json<{ token: string; account: Account }>(await request(`${base()}/v1/account/register`, { method: 'POST', headers: headers() }));
  await setSession(res.token);
  setAccount(res.account);
  return res.account;
}

let pending: Promise<Account | null> | null = null;

/**
 * Makes sure this phone has an account and fetches its latest numbers. Creates an anonymous one the
 * first time, and a new one if the server no longer knows the session (deleted account).
 * Never throws: returns null when the server can't be reached.
 */
export function ensureAccount(): Promise<Account | null> {
  if (pending) return pending;
  pending = (async () => {
    if (!useAccount.getState().account) {
      const cached = await kv.getItem(CACHE).catch(() => null);
      if (cached) useAccount.setState({ account: JSON.parse(cached) as Account });
    }
    try {
      if (!apiUrl()) return null;
      const token = await loadSession();
      if (!token) return await register();
      try {
        const { account } = await json<{ account: Account }>(await request(`${base()}/v1/account`, { headers: headers() }));
        setAccount(account);
        return account;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return await register();
        throw e;
      }
    } catch {
      useAccount.setState({ offline: true });
      return null;
    }
  })().finally(() => {
    pending = null;
  });
  return pending;
}

/** Asks the server to re-check purchases with the store (after a purchase or a restore). */
export async function syncPurchases(): Promise<Account> {
  const { account } = await json<{ account: Account }>(await request(`${base()}/v1/account/sync`, { method: 'POST', headers: headers() }, 30_000));
  setAccount(account);
  return account;
}

/** A test purchase on a dev server (no store, no money). */
export async function devPurchase(product: string, trial = false): Promise<Account> {
  const { account } = await json<{ account: Account }>(
    await request(`${base()}/v1/account/dev-purchase`, { method: 'POST', headers: headers(), body: JSON.stringify({ product, trial }) }),
  );
  setAccount(account);
  return account;
}

export async function updateName(name: string): Promise<void> {
  const { account } = await json<{ account: Account }>(await request(`${base()}/v1/account`, { method: 'PATCH', headers: headers(), body: JSON.stringify({ name }) }));
  setAccount(account);
}

/**
 * Sends Apple's identity token to the server, with the one-time authorization code (the server swaps it
 * for the token it needs to revoke Sign in with Apple if the account is ever deleted). Returns the
 * account, which may be a different one (signed in before on another phone): `switched` says so.
 */
export async function linkAppleAccount(identityToken: string, name: string | null, authorizationCode: string | null): Promise<{ account: Account; switched: boolean }> {
  const res = await json<{ token: string | null; switched?: boolean; account: Account }>(
    await request(`${base()}/v1/account/apple`, { method: 'POST', headers: headers(), body: JSON.stringify({ identityToken, name, authorizationCode }) }, 30_000),
  );
  if (res.token) await setSession(res.token);
  setAccount(res.account);
  return { account: res.account, switched: Boolean(res.switched ?? res.token) };
}

/** Signs this phone out and starts a fresh free account. Purchases come back with Restore purchases or by signing in again. */
export async function signOut(): Promise<void> {
  await request(`${base()}/v1/account/sign-out`, { method: 'POST', headers: headers() }).catch(() => null);
  await setSession(null);
  await kv.removeItem(CACHE).catch(() => {});
  useAccount.setState({ account: null });
  await ensureAccount();
}

/** Deletes the account on the server (Apple requires this to be possible in the app), then starts a fresh one. */
export async function deleteAccount(): Promise<void> {
  await json(await request(`${base()}/v1/account`, { method: 'DELETE', headers: headers() }));
  await setSession(null);
  await kv.removeItem(CACHE).catch(() => {});
  useAccount.setState({ account: null });
  await ensureAccount();
}

// ---- Words for the numbers ----

const DAY = 86_400_000;

/** "Refills tomorrow", "Refills in 3 days", "Refills on 12 Jan". */
export function refillText(resetsAt: number, now = Date.now()): string {
  const days = Math.ceil((resetsAt - now) / DAY);
  if (days <= 1) return 'Refills tomorrow';
  if (days <= 6) return `Refills in ${days} days`;
  return `Refills on ${new Date(resetsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

/** "this week" / "this month" / "in your trial" */
export const periodWord = (a: Pick<Account, 'period' | 'trial'>) => (a.trial ? 'in your trial' : a.period === 'week' ? 'this week' : 'this month');

/** "1 workout left this week" (+ credits). */
export function allowanceText(a: Account): string {
  const left = `${a.remaining} ${a.remaining === 1 ? 'workout' : 'workouts'} left ${periodWord(a)}`;
  return a.credits > 0 ? `${left} + ${a.credits} extra` : left;
}

/** How many imports the person can start right now. */
export const canImport = (a: Account | null) => !a || !a.billing || a.remaining + a.credits > 0;
