import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { database, transaction } from './db.ts';
import { PLANS, TRIAL_CONVERSIONS, type PlanId } from './plans.ts';

/**
 * Accounts, plans and the conversion allowance.
 *
 * Every install gets an anonymous account on first launch (no sign-in needed to use the app). Signing
 * in with Apple attaches that Apple ID, so the plan and credits follow the person to a new phone.
 * The account id is also the RevenueCat app user id.
 *
 * Stored in the server's SQLite database (DATA_DIR/wodstash.db), one row per account, written as each
 * account changes. Kept in memory too, for quick lookups. An old DATA_DIR/accounts.json is moved in
 * on first start. One server only: move to Postgres before running more than one.
 */

export interface Account {
  id: string;
  createdAt: number;
  /** sha256 of each live session token (one per signed-in device). Tokens themselves are never stored. */
  tokens: string[];
  appleSub?: string | null;
  /** Apple refresh token from Sign in with Apple, kept only so deleting the account can revoke it (Apple requires that). */
  appleRefreshToken?: string | null;
  email?: string | null;
  name?: string | null;
  plan: PlanId;
  /** When the paid plan ends (ms). Renewals push it forward. */
  planExpiresAt?: number | null;
  /** False once the person has turned off auto-renew (the plan still runs until planExpiresAt). */
  willRenew?: boolean;
  /** In the store's free trial (no payment yet). The trial has a smaller allowance (TRIAL_CONVERSIONS). */
  trial?: boolean;
  /** Where the plan came from: the store (through RevenueCat) or a test purchase on a dev server. */
  planSource?: 'store' | 'dev' | null;
  /** Start of the current allowance period (ms). */
  periodStart: number;
  /** Conversions used from this period's allowance. */
  used: number;
  /** Bought conversions, used once the allowance runs out. They never expire. */
  credits: number;
  /** Store transaction ids already turned into credits, so a webhook and a sync never add a pack twice. */
  creditedTx: string[];
}

/** One import's charge, kept on the job so a failed import can give it back. */
export interface Charge {
  accountId: string;
  kind: 'allowance' | 'credit' | 'none';
  periodStart: number;
}

/** BILLING=on blocks imports past the allowance. Off (the default for local testing), usage is counted but never blocks. */
export const BILLING = process.env.BILLING === 'on';
/** Lets the app's paywall "buy" without a store, for testing before App Store Connect is set up. Never on in production. */
export const DEV_PURCHASES = process.env.BILLING_DEV_PURCHASES === 'on';

const DAY = 86_400_000;
/** A lapsed subscription keeps working this long, while the store retries a failed payment. */
const GRACE_MS = 3 * DAY;

/** The JSON file accounts lived in before the database (moved in once, then renamed .migrated). */
let legacyFile = path.join(path.resolve(process.env.DATA_DIR || './data'), 'accounts.json');
let accounts = new Map<string, Account>();
let byToken = new Map<string, string>();
let loaded: Promise<void> | null = null;

/** Tests point the old JSON file somewhere else (the database is set with useDatabaseFile). */
export function useAccountsFile(p: string) {
  legacyFile = p;
  accounts = new Map();
  byToken = new Map();
  loaded = null;
}

async function migrateLegacy() {
  let list: Account[];
  try {
    list = JSON.parse(await readFile(legacyFile, 'utf8')) as Account[];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw e;
  }
  const db = database();
  const have = db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number };
  if (have.n === 0) writeRows(list);
  await rename(legacyFile, `${legacyFile}.migrated`);
  console.log(`[accounts] moved ${list.length} account(s) from accounts.json into the database`);
}

async function load() {
  if (!loaded) {
    loaded = (async () => {
      await migrateLegacy();
      const rows = database().prepare('SELECT data FROM accounts').all() as { data: string }[];
      for (const r of rows) {
        const a = JSON.parse(r.data) as Account;
        accounts.set(a.id, a);
        for (const t of a.tokens) byToken.set(t, a.id);
      }
    })();
    // A failed load (unreadable file) is tried again on the next request instead of being remembered.
    loaded.catch(() => {
      loaded = null;
    });
  }
  return loaded;
}

function writeRows(list: Account[]) {
  transaction((db) => {
    const put = db.prepare('INSERT INTO accounts (id, apple_sub, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET apple_sub = excluded.apple_sub, data = excluded.data');
    const clear = db.prepare('DELETE FROM tokens WHERE account_id = ?');
    const tok = db.prepare('INSERT OR REPLACE INTO tokens (hash, account_id) VALUES (?, ?)');
    for (const a of list) {
      put.run(a.id, a.appleSub ?? null, JSON.stringify(a));
      clear.run(a.id);
      for (const t of a.tokens) tok.run(t, a.id);
    }
  });
}

/** Saves the given accounts (all of them when none are named). Synchronous under the hood, so writes never interleave. */
async function persist(...list: Account[]): Promise<void> {
  // An account deleted while a slow request held it (a RevenueCat sync) is never written back.
  writeRows(list.length ? list.filter((a) => accounts.get(a.id) === a) : [...accounts.values()]);
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

function newToken(a: Account): string {
  const token = randomBytes(32).toString('base64url');
  const h = hash(token);
  // Keep the newest 10 devices.
  a.tokens = [...a.tokens, h].slice(-10);
  byToken.set(h, a.id);
  return token;
}

export async function createAccount(now = Date.now()): Promise<{ account: Account; token: string }> {
  await load();
  const account: Account = { id: randomUUID(), createdAt: now, tokens: [], plan: 'free', periodStart: now, used: 0, credits: 0, creditedTx: [] };
  accounts.set(account.id, account);
  const token = newToken(account);
  await persist(account);
  return { account, token };
}

export async function accountForToken(token: string | undefined | null): Promise<Account | null> {
  if (!token || token.length > 200) return null;
  await load();
  const id = byToken.get(hash(token));
  return (id && accounts.get(id)) || null;
}

export async function getAccount(id: string): Promise<Account | null> {
  await load();
  return accounts.get(id) ?? null;
}

async function findByApple(sub: string): Promise<Account | null> {
  await load();
  for (const a of accounts.values()) if (a.appleSub === sub) return a;
  return null;
}

export async function updateProfile(a: Account, patch: { name?: string | null }) {
  if (patch.name !== undefined) a.name = patch.name?.trim().slice(0, 60) || null;
  await persist(a);
}

/**
 * Sign in with Apple. If this Apple ID already has an account (another phone, or a reinstall),
 * this phone switches to it: the anonymous account's bought credits move across and it is removed.
 * Otherwise the Apple ID is attached to the current account.
 */
export async function linkApple(
  current: Account,
  apple: { sub: string; email?: string | null; name?: string | null; refreshToken?: string | null },
): Promise<{ account: Account; token: string | null; switched: boolean }> {
  const existing = await findByApple(apple.sub);
  if (existing && existing.id !== current.id) {
    if (apple.refreshToken) existing.appleRefreshToken = apple.refreshToken;
    existing.credits += current.credits;
    existing.creditedTx = [...new Set([...existing.creditedTx, ...current.creditedTx])].slice(-500);
    if (apple.email) existing.email = apple.email;
    if (!existing.name && apple.name) existing.name = apple.name;
    // The anonymous account only goes if nothing paid is tied to it; otherwise it stays (RevenueCat may still point at it).
    let keep: Account[] = [existing];
    if (current.plan === 'free' && !current.appleSub) removeAccount(current);
    else {
      current.credits = 0;
      keep = [existing, current];
    }
    const token = newToken(existing);
    await persist(...keep);
    return { account: existing, token, switched: true };
  }
  current.appleSub = apple.sub;
  if (apple.refreshToken) current.appleRefreshToken = apple.refreshToken;
  if (apple.email) current.email = apple.email;
  if (!current.name && apple.name) current.name = apple.name;
  await persist(current);
  return { account: current, token: null, switched: false };
}

export async function signOut(a: Account, token: string) {
  const h = hash(token);
  a.tokens = a.tokens.filter((t) => t !== h);
  byToken.delete(h);
  await persist(a);
}

function removeAccount(a: Account) {
  for (const t of a.tokens) byToken.delete(t);
  accounts.delete(a.id);
  transaction((db) => {
    db.prepare('DELETE FROM tokens WHERE account_id = ?').run(a.id);
    db.prepare('DELETE FROM accounts WHERE id = ?').run(a.id);
  });
}

export async function deleteAccount(a: Account) {
  removeAccount(a);
}

// ---- Plans and allowance ----

function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  // 31 Jan + 1 month = 28/29 Feb, not 3 Mar.
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

/** Conversions this account gets each period: a trial gets TRIAL_CONVERSIONS until the first payment. */
export function allowanceOf(a: Pick<Account, 'plan' | 'trial'>): number {
  const full = PLANS[a.plan].conversions;
  return a.plan !== 'free' && a.trial ? Math.min(full, TRIAL_CONVERSIONS) : full;
}

export function periodEnd(a: Pick<Account, 'plan' | 'periodStart'>): number {
  return PLANS[a.plan].period === 'week' ? a.periodStart + 7 * DAY : addMonths(a.periodStart, 1);
}

/** Lapsed plans drop to free and finished periods refill. Returns true when something changed. */
export function refresh(a: Account, now = Date.now()): boolean {
  let changed = false;
  // The grace period is for a renewal the store is still retrying. A plan or trial the person cancelled
  // ends on its date: no free extra days.
  const grace = a.willRenew === false ? 0 : GRACE_MS;
  if (a.plan !== 'free' && a.planExpiresAt != null && now > a.planExpiresAt + grace) {
    setPlan(a, 'free', null, now);
    changed = true;
  }
  // Jump whole periods at once (an account untouched for a year).
  for (let i = 0; i < 1000 && now >= periodEnd(a); i++) {
    a.periodStart = periodEnd(a);
    a.used = 0;
    changed = true;
  }
  return changed;
}

/**
 * Moves an account to a plan. A new plan starts a fresh allowance period; a renewal of the same plan doesn't.
 * The first payment after a free trial does: the trial's small allowance turns into a full month.
 * `trial` left out keeps what the account had (a cancellation event doesn't say).
 */
export function setPlan(
  a: Account,
  plan: PlanId,
  expiresAt: number | null,
  now = Date.now(),
  opts: { willRenew?: boolean; source?: Account['planSource']; trial?: boolean } = {},
) {
  const trial = plan === 'free' ? false : a.plan === plan ? (opts.trial ?? a.trial ?? false) : (opts.trial ?? false);
  if (a.plan !== plan || (a.trial && !trial)) {
    a.plan = plan;
    a.periodStart = now;
    a.used = 0;
  }
  a.trial = trial || undefined;
  a.planExpiresAt = plan === 'free' ? null : expiresAt;
  a.willRenew = plan === 'free' ? undefined : (opts.willRenew ?? true);
  a.planSource = plan === 'free' ? null : (opts.source ?? 'store');
}

export function addCredits(a: Account, txId: string, amount: number): boolean {
  if (a.creditedTx.includes(txId)) return false;
  a.credits += amount;
  // Every credited pack is remembered for good: forgetting old ones would let a long history credit them twice.
  a.creditedTx = [...a.creditedTx, txId];
  return true;
}

/**
 * Takes a refunded pack's workouts back (never below zero: some may be spent). Once per transaction.
 * The transaction is marked as credited either way, so a purchase event or sync that arrives after the
 * refund never adds the pack.
 */
export function revokeCredits(a: Account, txId: string, amount: number): boolean {
  const mark = `refund:${txId}`;
  if (a.creditedTx.includes(mark)) return false;
  const credited = a.creditedTx.includes(txId);
  if (credited) a.credits = Math.max(0, a.credits - amount);
  a.creditedTx = [...a.creditedTx.filter((t) => t !== txId), txId, mark];
  return true;
}

export class AllowanceError extends Error {
  code = 'allowance' as const;
}

/**
 * Takes one conversion for an import: from the allowance first, then from bought credits.
 * With BILLING off it never refuses (charge kind "none" once both are used up).
 */
export async function charge(a: Account, now = Date.now()): Promise<Charge> {
  refresh(a, now);
  const plan = PLANS[a.plan];
  const allowance = allowanceOf(a);
  let kind: Charge['kind'];
  if (a.used < allowance) {
    a.used++;
    kind = 'allowance';
  } else if (a.credits > 0) {
    a.credits--;
    kind = 'credit';
  } else if (!BILLING) {
    kind = 'none';
  } else {
    throw new AllowanceError(
      a.plan === 'free'
        ? `You’ve used this week’s free workout. Upgrade to wodstash plus or buy a pack of conversions.`
        : a.trial
          ? `You’ve used the ${allowance} workouts in your free trial. You get ${plan.conversions} a month once your plan starts, or buy a pack to keep going now.`
          : `You’ve used all ${plan.conversions} conversions this month. Buy a pack to keep going.`,
    );
  }
  await persist(a);
  return { accountId: a.id, kind, periodStart: a.periodStart };
}

/** Gives a failed import's conversion back. An allowance charge from an earlier period isn't refunded (it refilled anyway). */
export async function refund(c: Charge | null | undefined) {
  if (!c || c.kind === 'none') return;
  const a = await getAccount(c.accountId);
  if (!a) return;
  if (c.kind === 'credit') a.credits++;
  else if (a.periodStart === c.periodStart) a.used = Math.max(0, a.used - 1);
  await persist(a);
}

/** Saves accounts changed outside this file (plans, credits). Name them; with none, every account is written. */
export async function save(...list: Account[]) {
  await persist(...list);
}

/** What the app sees. */
export function publicAccount(a: Account, now = Date.now()) {
  refresh(a, now);
  const plan = PLANS[a.plan];
  const allowance = allowanceOf(a);
  return {
    id: a.id,
    name: a.name ?? null,
    email: a.email ?? null,
    signedIn: Boolean(a.appleSub),
    plan: a.plan,
    planName: plan.name,
    planExpiresAt: a.planExpiresAt ?? null,
    willRenew: a.willRenew ?? null,
    /** In the free trial: planExpiresAt is when it ends and the first payment is taken (unless cancelled). */
    trial: Boolean(a.trial),
    planSource: a.planSource ?? null,
    allowance,
    period: plan.period,
    used: a.used,
    remaining: Math.max(0, allowance - a.used),
    resetsAt: periodEnd(a),
    credits: a.credits,
    /** What wodstash plus includes, for the paywall. */
    plusAllowance: PLANS.monthly.conversions,
    /** What the free trial includes, for the paywall and the trial screen. */
    trialAllowance: Math.min(PLANS.monthly.conversions, TRIAL_CONVERSIONS),
    billing: BILLING,
    devPurchases: DEV_PURCHASES,
  };
}
