import type { Context, Hono } from 'hono';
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
import { exchangeAppleCode, revokeAppleToken, verifyAppleToken } from './apple.ts';
import { clientIp, registerLimit } from './guard.ts';
import { deleteJobsOf, moveJobsTo } from './jobs.ts';
import { CREDIT_PACKS, planForProduct } from './plans.ts';
import { deleteLibrary } from './sync.ts';
import { deleteSubscriber, handleWebhook, revenueCatConfigured, syncAccount, webhookAuthorized } from './revenuecat.ts';

/** The app sends its session token in this header with every request. */
export const USER_HEADER = 'X-User-Token';

export async function currentAccount(c: Context): Promise<Account | null> {
  return accountForToken(c.req.header(USER_HEADER));
}

export function mountAccountRoutes(app: Hono) {
  app.post('/v1/account/register', async (c) => {
    if (!registerLimit.take(clientIp(c))) return c.json({ error: 'Too many new accounts from this network. Try again later.' }, 429);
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
    const body = z
      .object({ identityToken: z.string().min(20).max(5000), name: z.string().max(200).nullish(), authorizationCode: z.string().max(2000).nullish() })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Send the identity token from Sign in with Apple.' }, 400);
    let apple;
    try {
      apple = await verifyAppleToken(body.data.identityToken);
    } catch (e) {
      console.warn(`[account] Apple sign-in refused: ${(e as Error).message}`);
      return c.json({ error: 'Apple didn’t confirm that sign-in. Try again.' }, 401);
    }
    // Kept only so deleting the account can revoke Apple's tokens (Apple requires it). Null when not set up.
    const refreshToken = body.data.authorizationCode ? await exchangeAppleCode(body.data.authorizationCode) : null;
    const { account, token, switched } = await linkApple(a, { sub: apple.sub, email: apple.email, name: body.data.name ?? null, refreshToken });
    // Moved onto an existing account: it takes over this phone's imports (for account deletion).
    if (account.id !== a.id) await moveJobsTo(a.id, account.id);
    return c.json({ token, switched, account: publicAccount(account) });
  });

  app.post('/v1/account/sign-out', async (c) => {
    const a = await currentAccount(c);
    if (a) await signOut(a, c.req.header(USER_HEADER) as string);
    return c.json({ ok: true });
  });

  app.delete('/v1/account', async (c) => {
    const a = await currentAccount(c);
    if (!a) return c.json({ error: 'Signed out', code: 'signed_out' }, 401);
    // Their data first, the account last: if deleting files fails, the account is still there and the
    // app reports the failure, so the person can try again (nothing is left behind under a deleted account).
    const removed = await deleteJobsOf(a.id);
    await deleteLibrary(a.id);
    await deleteAccount(a);
    // Best effort, after the account is already gone, and not awaited: a slow Apple or RevenueCat
    // must never make the app's delete request time out (it would show a failure for a done delete).
    void Promise.all([a.appleRefreshToken ? revokeAppleToken(a.appleRefreshToken) : Promise.resolve(null), deleteSubscriber(a.id)]).then(([revoked, rcDeleted]) =>
      console.log(`[account] deleted ${a.id} and ${removed} import(s)${a.appleSub ? ` (Apple tokens revoked: ${revoked ?? 'no token'})` : ''} (RevenueCat: ${rcDeleted})`),
    );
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
    const body = z.object({ product: z.string().max(100), trial: z.boolean().optional() }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Send a product.' }, 400);
    const { product, trial } = body.data;
    const plan = planForProduct(product);
    if (plan) {
      // A test trial lasts 3 days, like the store's.
      const days = trial ? 3 : plan === 'yearly' ? 365 : 30;
      setPlan(a, plan, Date.now() + days * 86_400_000, Date.now(), { source: 'dev', trial: Boolean(trial) });
    } else if (product === 'free') {
      setPlan(a, 'free', null);
    } else if (CREDIT_PACKS[product]) {
      addCredits(a, `dev-${Date.now()}`, CREDIT_PACKS[product]);
    } else {
      return c.json({ error: 'Unknown product.' }, 400);
    }
    await save(a);
    return c.json({ account: publicAccount(a) });
  });

  // RevenueCat → Integrations → Webhooks. Outside /v1 so it doesn't need the app's token.
  app.post('/webhooks/revenuecat', async (c) => {
    if (!webhookAuthorized(c.req.header('Authorization'))) return c.json({ error: 'Unauthorized' }, 401);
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
