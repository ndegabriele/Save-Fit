import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Protections for a server on the internet (see docs/HOSTING.md): who may import, how often,
 * and how much the server's own Claude key may spend in a day. Every limit is an env setting;
 * the defaults keep local testing on a Mac working exactly as before.
 */

const on = (v: string | undefined, fallback: boolean) => (v == null || v === '' ? fallback : v === 'on');

/** off: the X-Anthropic-Key header is ignored and every import uses the server's own key. */
export const USER_KEYS = on(process.env.ALLOW_USER_KEYS, true);
/** off: the old route that downloads a post's video from a link is closed (the phone streams instead). */
export const DOWNLOADS = on(process.env.ALLOW_DOWNLOADS, true);
/** on: imports need an account (the app makes one per install), even with BILLING off. */
export const REQUIRE_ACCOUNT = on(process.env.REQUIRE_ACCOUNT, false);

/**
 * The caller's address. On Fly.io the proxy sets Fly-Client-IP and the caller can't forge it;
 * X-Forwarded-For is only trusted when TRUST_PROXY=on (behind some other proxy).
 */
export function clientIp(c: Context): string {
  const fly = c.req.header('Fly-Client-IP')?.trim();
  if (fly) return fly;
  if (process.env.TRUST_PROXY === 'on') {
    const fwd = c.req.header('X-Forwarded-For')?.split(',')[0]?.trim();
    if (fwd) return fwd;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Sliding-window limits kept in memory: fine for one machine (a restart just forgets them). */
export class RateLimit {
  private hits = new Map<string, number[]>();
  readonly max: number;
  readonly windowMs: number;
  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  /** Records a hit and returns true, or returns false (records nothing) when the key is over the limit. */
  take(key: string, now = Date.now()): boolean {
    if (this.max <= 0) return true;
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 50_000) this.sweep(now);
    return true;
  }

  private sweep(now: number) {
    for (const [k, list] of this.hits) if (!list.some((t) => now - t < this.windowMs)) this.hits.delete(k);
  }
}

const num = (v: string | undefined, fallback: number) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** New anonymous accounts from one address (default 20 a day). */
export const registerLimit = new RateLimit(num(process.env.ACCOUNTS_PER_IP_PER_DAY, 20), DAY);
/** Imports one account (or, without one, one address) may start: a burst limit and an hourly one. */
export const importBurstLimit = new RateLimit(num(process.env.IMPORTS_PER_MINUTE, 3), MIN);
export const importHourLimit = new RateLimit(num(process.env.IMPORTS_PER_HOUR, 15), HOUR);
/** Every /v1 request from one address, to stop a script hammering the server (polling included). */
export const requestLimit = new RateLimit(num(process.env.REQUESTS_PER_IP_PER_MINUTE, 240), MIN);
/** Synced pictures: a phone signing in fetches a whole library's covers and stills at once. */
export const fileLimit = new RateLimit(num(process.env.SYNC_FILES_PER_IP_PER_MINUTE, 1200), MIN);

/** Anonymous training fixes from one address (default 60 an hour), so nobody can fill the disk with them. */
export const correctionLimit = new RateLimit(num(process.env.CORRECTIONS_PER_IP_PER_HOUR, 60), HOUR);

/** Takes one import from the caller's limits. Returns a message when they're over, else null. */
export function takeImport(who: string): string | null {
  if (!importBurstLimit.take(who)) return 'Slow down a little: try that again in a minute.';
  if (!importHourLimit.take(who)) return 'That’s a lot of imports in an hour. Try again a bit later.';
  return null;
}

/**
 * What the server's own Claude key spent today (UTC), saved in DATA_DIR/spend.json so a restart
 * doesn't reset it. Past DAILY_SPEND_CAP_USD new imports pause until midnight UTC. 0 = no cap.
 * Imports on a user's own key don't count.
 */
export const DAILY_CAP = num(process.env.DAILY_SPEND_CAP_USD, 0);
let spendFile = path.join(path.resolve(process.env.DATA_DIR || './data'), 'spend.json');
let spend: { day: string; usd: number; imports: number } | null = null;
let warned = '';

const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export function useSpendFile(p: string) {
  spendFile = p;
  spend = null;
}

async function loadSpend(now = Date.now()) {
  if (!spend) {
    try {
      spend = JSON.parse(await readFile(spendFile, 'utf8'));
    } catch {
      spend = null;
    }
  }
  if (!spend || spend.day !== today(now)) spend = { day: today(now), usd: 0, imports: 0 };
  return spend;
}

export async function addSpend(usd: number, now = Date.now()) {
  if (!(usd > 0)) return;
  const s = await loadSpend(now);
  s.usd += usd;
  s.imports += 1;
  await mkdir(path.dirname(spendFile), { recursive: true });
  const tmp = `${spendFile}.tmp`;
  await writeFile(tmp, JSON.stringify(s));
  await rename(tmp, spendFile);
  if (DAILY_CAP > 0 && s.usd >= DAILY_CAP && warned !== s.day) {
    warned = s.day;
    console.warn(`[spend] Daily cap reached: $${s.usd.toFixed(2)} of $${DAILY_CAP} on ${s.imports} imports. New imports pause until midnight UTC.`);
  }
}

/** True when today's spend has reached the cap. */
export async function overDailyCap(cap = DAILY_CAP, now = Date.now()): Promise<boolean> {
  if (!(cap > 0)) return false;
  return (await loadSpend(now)).usd >= cap;
}

export async function spendToday(now = Date.now()) {
  const s = await loadSpend(now);
  return { day: s.day, usd: Math.round(s.usd * 1000) / 1000, imports: s.imports, cap: DAILY_CAP || null };
}
