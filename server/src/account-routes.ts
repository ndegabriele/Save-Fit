import type { Context, Hono } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { z } from 'zod';
import {
  accountForToken,
  addCredits,
  createAccount,
  deleteAccount,
  DEV_PURCHASES,
  linkApple,
  publicAccount,
  save,
  setPlan,
  signOut,
  updateProfile,
  type Account,
} from './accounts.ts';
import { verifyAppleToken } from './apple.ts';
import { CREDIT_PACKS, planForProduct } from './plans.ts';
import { handleWebhook, revenueCatConfigured, syncAccount, WEBHOOK_AUTH } from './revenuecat.ts';

/** The app sends its session token in this header with every request. */
export const USER_HEADER = 'X-User-Token';

export async function currentAccount(c: Context): Promise<Account | null> {
  return accountForToken(c.req.header(USER_HEADER));
}

// New anonymous accounts: at most 20 an hour from one address.
const registrations = new Map<string, number[]>();
function allowRegistration(ip: string): boolean {
  const now = Date.now();
  const recent = (registrations.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= 20) return false;
  registrations.set(ip, [...recent, now]);
  return true;
}

function clientIp(c: Context): string {
  const fwd = c.req.header('X-Forwarded-For')?.split(',')[0]?.trim();
  if (fwd) return fwd;
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export function mountAccountRoutes(app: Hono) {
  app.post('/v1/account/register', async (c) => {
    if (!allowRegistration(clientIp(c))) return c.json({ error: 'Too many new accounts from this network. Try again later.' }, 429);
    const { account, token } = await createAccount();
    return c.json({ token, account: publicAccount(account) }, 201);
  });

  app.get('/v1/account', async (c) => {
    const a = await currentAccount(c);
    if (!a) return c.json({ error: 'Signed out', code: 'signed_out' }, 401);
    return c.json({ account: publicAccount(a) });
  });

  app.patch('/v1/account', async (c) => {
    const a = await currentAccount(c);
    if (!a) return c.json({ error: 'Signed out', code: 'signed_out' }, 401);
    const body = z.object({ name: z.string().max(200).nullish() }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Send a name.' }, 400);
    await updateProfile(a, { name: body.data.name ?? null });
    return c.json({ account: publicAccount(a) });
  });

  app.post('/v1/account/apple', async (c) => {
    const a = await currentAccount(c);
    if (!a) return c.json({ error: 'Signed out', code: 'signed_out' }, 401);
    const body = z.object({ identityToken: z.string().min(20).max(5000), name: z.string().max(200).nullish() }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Send the identity token from Sign in with Apple.' }, 400);
    let apple;
    try {
      apple = await verifyAppleToken(body.data.identityToken);
    } catch (e) {
      console.warn(`[account] Apple sign-in refused: ${(e as Error).message}`);
      return c.json({ error: 'Apple didn’t confirm that sign-in. Try again.' }, 401);
    }
    const { account, token } = await linkApple(a, { sub: apple.sub, email: apple.email, name: body.data.name ?? null });
    return c.json({ token, account: publicAccount(account) });
  });

  app.post('/v1/account/sign-out', async (c) => {
    const a = await currentAccount(c);
    if (a) await signOut(a, c.req.header(USER_HEADER) as string);
    return c.json({ ok: true });
  });

  app.delete('/v1/account', async (c) => {
    const a = await currentAccount(c);
    if (!a) return c.json({ error: 'Signed out', code: 'signed_out' }, 401);
    await deleteAccount(a);
    console.log(`[account] deleted ${a.id}`);
    return c.json({ ok: true });
  });

  // The app calls this right after a purchase or a restore, so the new plan shows straight away.
  app.post('/v1/account/sync', async (c) => {
    const a = await currentAccount(c);
    if (!a) return c.json({ error: 'Signed out', code: 'signed_out' }, 401);
    try {
      await syncAccount(a);
    } catch (e) {
      console.warn(`[account] sync failed: ${(e as Error).message}`);
      return c.json({ error: 'Couldn’t check your purchases right now. They’ll show up shortly.', account: publicAccount(a) }, 502);
    }
    return c.json({ account: publicAccount(a), synced: revenueCatConfigured() });
  });

  // Test purchases for a dev server (BILLING_DEV_PURCHASES=on): no store, no money.
  app.post('/v1/account/dev-purchase', async (c) => {
    if (!DEV_PURCHASES) return c.notFound();
    const a = await currentAccount(c);
    if (!a) return c.json({ error: 'Signed out', code: 'signed_out' }, 401);
    const body = z.object({ product: z.string().max(100) }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Send a product.' }, 400);
    const { product } = body.data;
    const plan = planForProduct(product);
    if (plan) {
      const days = plan === 'yearly' ? 365 : 30;
      setPlan(a, plan, Date.now() + days * 86_400_000, Date.now(), { source: 'dev' });
    } else if (product === 'free') {
      setPlan(a, 'free', null);
    } else if (CREDIT_PACKS[product]) {
      addCredits(a, `dev-${Date.now()}`, CREDIT_PACKS[product]);
    } else {
      return c.json({ error: 'Unknown product.' }, 400);
    }
    await save();
    return c.json({ account: publicAccount(a) });
  });

  // RevenueCat → Integrations → Webhooks. Outside /v1 so it doesn't need the app's token.
  app.post('/webhooks/revenuecat', async (c) => {
    if (!WEBHOOK_AUTH || c.req.header('Authorization') !== WEBHOOK_AUTH) return c.json({ error: 'Unauthorized' }, 401);
    const body = (await c.req.json().catch(() => null)) as { event?: Record<string, unknown> } | null;
    if (!body?.event) return c.json({ error: 'No event' }, 400);
    try {
      const touched = await handleWebhook(body.event);
      console.log(`[revenuecat] ${String(body.event.type)} for ${String(body.event.app_user_id)} (${touched} account${touched === 1 ? '' : 's'})`);
    } catch (e) {
      // 500 makes RevenueCat retry later.
      console.error(`[revenuecat] ${(e as Error).message}`);
      return c.json({ error: 'Try again' }, 500);
    }
    return c.json({ ok: true });
  });
}
