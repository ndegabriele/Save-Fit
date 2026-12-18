import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.BILLING = 'on';
process.env.BILLING_DEV_PURCHASES = 'on';
process.env.ANTHROPIC_API_KEY ||= 'sk-test';
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'wodstash-accounts-'));

const acc = await import('../src/accounts.ts');
const { appleClientSecret, verifyAppleToken } = await import('../src/apple.ts');
const { applySubscriber, handleWebhook } = await import('../src/revenuecat.ts');

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 31, 12);

test('free plan: one conversion a week, then refused, refilled after 7 days', async () => {
  const { account: a } = await acc.createAccount(T0);
  const c = await acc.charge(a, T0);
  assert.equal(c.kind, 'allowance');
  await assert.rejects(acc.charge(a, T0 + DAY), acc.AllowanceError);
  assert.equal((await acc.charge(a, T0 + 7 * DAY)).kind, 'allowance');
});

test('bought credits are used once the allowance runs out, and a failed import gives its conversion back', async () => {
  const { account: a } = await acc.createAccount(T0);
  acc.addCredits(a, 'tx1', 10);
  assert.equal(acc.addCredits(a, 'tx1', 10), false, 'same transaction never credits twice');
  await acc.charge(a, T0);
  const c = await acc.charge(a, T0);
  assert.equal(c.kind, 'credit');
  assert.equal(a.credits, 9);
  await acc.refund(c);
  assert.equal(a.credits, 10);
});

test('paid plan: monthly allowance from the purchase day, month ends clamp (31 Jan → 28 Feb)', () => {
  const a = { plan: 'free', periodStart: T0, used: 1, credits: 0, creditedTx: [], tokens: [], id: 'x', createdAt: T0 } as acc.Account;
  acc.setPlan(a, 'monthly', T0 + 30 * DAY, T0);
  assert.equal(a.used, 0);
  assert.equal(new Date(acc.periodEnd(a)).toISOString().slice(0, 10), '2026-02-28');
  // Lapsed past the grace period: back to free.
  acc.refresh(a, T0 + 40 * DAY);
  assert.equal(a.plan, 'free');
});

test('RevenueCat subscriber record sets the plan and credits packs once', () => {
  const a = { plan: 'free', periodStart: T0, used: 0, credits: 0, creditedTx: [], tokens: [], id: 'y', createdAt: T0 } as acc.Account;
  const sub = {
    entitlements: { plus: { expires_date: new Date(T0 + 365 * DAY).toISOString(), product_identifier: 'wodapp.plus.yearly' } },
    subscriptions: { 'wodapp.plus.yearly': { expires_date: null, unsubscribe_detected_at: '2026-02-01T00:00:00Z' } },
    non_subscriptions: { 'wodapp.credits.10': [{ id: 'a', store_transaction_id: '1000' }] },
  };
  applySubscriber(a, sub, T0);
  applySubscriber(a, sub, T0);
  assert.equal(a.plan, 'yearly');
  assert.equal(a.willRenew, false);
  assert.equal(a.credits, 10);
  applySubscriber(a, { entitlements: {} }, T0);
  assert.equal(a.plan, 'free');
});

test('webhook without a secret key applies the event itself', async () => {
  const { account: a } = await acc.createAccount();
  await handleWebhook({ type: 'INITIAL_PURCHASE', app_user_id: a.id, product_id: 'wodapp.plus.monthly', expiration_at_ms: Date.now() + 30 * DAY });
  assert.equal(a.plan, 'monthly');
  await handleWebhook({ type: 'NON_RENEWING_PURCHASE', app_user_id: a.id, product_id: 'wodapp.credits.25', transaction_id: 't9' });
  await handleWebhook({ type: 'NON_RENEWING_PURCHASE', app_user_id: a.id, product_id: 'wodapp.credits.25', transaction_id: 't9' });
  assert.equal(a.credits, 25);
  await handleWebhook({ type: 'EXPIRATION', app_user_id: a.id });
  assert.equal(a.plan, 'free');
});

test('free trial: 5 workouts, a full month from the first payment, no grace days once cancelled', async () => {
  const { account: a } = await acc.createAccount(T0);
  await acc.charge(a, T0);
  const trialSub = (unsub: string | null, period: string) => ({
    entitlements: { plus: { expires_date: new Date(T0 + 3 * DAY).toISOString(), product_identifier: 'wodapp.plus.yearly' } },
    subscriptions: { 'wodapp.plus.yearly': { expires_date: null, unsubscribe_detected_at: unsub, period_type: period } },
  });
  applySubscriber(a, trialSub(null, 'trial'), T0);
  assert.equal(a.trial, true);
  assert.equal(acc.publicAccount(a, T0).allowance, 5);
  assert.equal(acc.publicAccount(a, T0).remaining, 5, 'the free week used before the trial does not count');
  for (let i = 0; i < 5; i++) await acc.charge(a, T0 + DAY);
  await assert.rejects(acc.charge(a, T0 + DAY), /free trial/);
  // A re-sync during the trial changes nothing.
  applySubscriber(a, trialSub(null, 'trial'), T0 + DAY);
  assert.equal(a.used, 5);
  // First payment: a fresh full month.
  applySubscriber(a, { ...trialSub(null, 'normal'), entitlements: { plus: { expires_date: new Date(T0 + 368 * DAY).toISOString(), product_identifier: 'wodapp.plus.yearly' } } }, T0 + 3 * DAY);
  assert.equal(a.trial, undefined);
  assert.equal(a.used, 0);
  assert.equal(acc.publicAccount(a, T0 + 3 * DAY).allowance, 20);

  // Cancelled during the trial: free again the moment it ends, no grace days.
  const { account: b } = await acc.createAccount(T0);
  applySubscriber(b, trialSub('2026-02-01T00:00:00Z', 'trial'), T0);
  assert.equal(b.willRenew, false);
  acc.refresh(b, T0 + 3 * DAY + 1000);
  assert.equal(b.plan, 'free');
});

test('webhook: trial start, cancellation keeps the trial, a refunded pack is taken back once', async () => {
  const { account: a } = await acc.createAccount();
  await handleWebhook({ type: 'INITIAL_PURCHASE', period_type: 'TRIAL', app_user_id: a.id, product_id: 'wodapp.plus.monthly', expiration_at_ms: Date.now() + 3 * DAY });
  assert.equal(a.trial, true);
  await handleWebhook({ type: 'CANCELLATION', app_user_id: a.id, product_id: 'wodapp.plus.monthly', expiration_at_ms: Date.now() + 3 * DAY });
  assert.equal(a.trial, true);
  assert.equal(a.willRenew, false);
  await handleWebhook({ type: 'NON_RENEWING_PURCHASE', app_user_id: a.id, product_id: 'wodapp.credits.10', transaction_id: 'p1' });
  assert.equal(a.credits, 10);
  a.credits = 4; // six spent
  const refund = { type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', app_user_id: a.id, product_id: 'wodapp.credits.10', transaction_id: 'p1' };
  await handleWebhook(refund);
  await handleWebhook(refund);
  assert.equal(a.credits, 0);
  await handleWebhook({ type: 'NON_RENEWING_PURCHASE', app_user_id: a.id, product_id: 'wodapp.credits.10', transaction_id: 'p1' });
  assert.equal(a.credits, 0, 'a refunded pack is never credited again');
  // Refund seen before the purchase: nothing to take, and the late purchase never credits.
  await handleWebhook({ ...refund, transaction_id: 'p2' });
  await handleWebhook({ type: 'NON_RENEWING_PURCHASE', app_user_id: a.id, product_id: 'wodapp.credits.10', transaction_id: 'p2' });
  assert.equal(a.credits, 0);
});

test('Apple identity token: signature, audience and expiry are checked', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' } as { kty: string; kid: string };
  const make = (claims: object) => {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${h}.${p}.${sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url')}`;
  };
  const exp = Math.floor(Date.now() / 1000) + 600;
  const good = make({ iss: 'https://appleid.apple.com', aud: 'app.wodapp.mobile', exp, sub: '001.abc', email: 'x@privaterelay.appleid.com' });
  assert.deepEqual(await verifyAppleToken(good, { keys: [jwk] }), { sub: '001.abc', email: 'x@privaterelay.appleid.com' });
  await assert.rejects(verifyAppleToken(make({ iss: 'https://appleid.apple.com', aud: 'other.app', exp, sub: 's' }), { keys: [jwk] }), /audience/);
  await assert.rejects(verifyAppleToken(make({ iss: 'https://appleid.apple.com', aud: 'app.wodapp.mobile', exp: 1, sub: 's' }), { keys: [jwk] }), /expired/);
  const tampered = good.replace(/\.[^.]+\./, `.${Buffer.from(JSON.stringify({ iss: 'https://appleid.apple.com', aud: 'app.wodapp.mobile', exp, sub: 'someone-else' })).toString('base64url')}.`);
  await assert.rejects(verifyAppleToken(tampered, { keys: [jwk] }), /signature/);
});

test('signing in with an Apple ID that already has an account switches to it and brings credits along', async () => {
  const { account: first } = await acc.createAccount();
  await acc.linkApple(first, { sub: 'apple-1' });
  const { account: phone2 } = await acc.createAccount();
  acc.addCredits(phone2, 'p2', 10);
  const { account, token } = await acc.linkApple(phone2, { sub: 'apple-1' });
  assert.equal(account.id, first.id);
  assert.ok(token);
  assert.equal(first.credits, 10);
  assert.equal(await acc.getAccount(phone2.id), null);
});

test('a paid anonymous account that switches to an existing Apple account hands its credits over once, not twice', async () => {
  const { account: first } = await acc.createAccount();
  await acc.linkApple(first, { sub: 'apple-2' });
  const { account: paidPhone } = await acc.createAccount();
  acc.setPlan(paidPhone, 'monthly', Date.now() + 30 * DAY);
  acc.addCredits(paidPhone, 'pp', 10);
  const { account, switched } = await acc.linkApple(paidPhone, { sub: 'apple-2', refreshToken: 'r1' });
  assert.equal(switched, true);
  assert.equal(account.id, first.id);
  assert.equal(first.credits, 10);
  assert.equal(first.appleRefreshToken, 'r1');
  // The paid account stays (RevenueCat still points at it) but no longer holds the credits.
  assert.equal((await acc.getAccount(paidPhone.id))?.credits, 0);
});

test('webhook TRANSFER without a secret key takes the plan off the old owner', async () => {
  const { account: from } = await acc.createAccount();
  const { account: to } = await acc.createAccount();
  acc.setPlan(from, 'yearly', Date.now() + 300 * DAY);
  await handleWebhook({ type: 'TRANSFER', transferred_from: [from.id], transferred_to: [to.id] });
  assert.equal(from.plan, 'free');
});

test('Apple client secret is an ES256 JWT for our bundle id that verifies with the key', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const jwt = appleClientSecret('app.wodapp.mobile', Date.UTC(2026, 0, 1), pem, 'KEY123', 'TEAM123');
  const [h, p, s] = jwt.split('.') as [string, string, string];
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url').toString()), { alg: 'ES256', kid: 'KEY123' });
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.equal(claims.iss, 'TEAM123');
  assert.equal(claims.sub, 'app.wodapp.mobile');
  assert.equal(claims.aud, 'https://appleid.apple.com');
  assert.equal(claims.exp - claims.iat, 300);
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
});

test('HTTP: register, see the allowance, get refused with 402 once it is used, buy a test pack', async () => {
  const { default: app } = await import('../src/index.ts');
  const reg = await app.request('/v1/account/register', { method: 'POST' });
  assert.equal(reg.status, 201);
  const { token, account } = (await reg.json()) as { token: string; account: { remaining: number; plan: string } };
  assert.equal(account.plan, 'free');
  assert.equal(account.remaining, 1);
  const headers = { 'X-User-Token': token, 'Content-Type': 'application/json' };
  // No token at all while billing is on.
  assert.equal((await app.request('/v1/imports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'squats' }) })).status, 401);
  // Use up the free conversion directly, then the import is refused.
  const a = (await acc.accountForToken(token))!;
  await acc.charge(a);
  const refused = await app.request('/v1/imports', { method: 'POST', headers, body: JSON.stringify({ text: 'squats' }) });
  assert.equal(refused.status, 402);
  assert.equal(((await refused.json()) as { code: string }).code, 'allowance');
  const bought = await app.request('/v1/account/dev-purchase', { method: 'POST', headers, body: JSON.stringify({ product: 'wodapp.credits.10' }) });
  assert.equal(((await bought.json()) as { account: { credits: number } }).account.credits, 10);
  const del = await app.request('/v1/account', { method: 'DELETE', headers });
  assert.equal(del.status, 200);
  assert.equal((await app.request('/v1/account', { headers })).status, 401);
});

test('a long purchase history never credits a pack twice (audit 25)', async () => {
  const { account: a } = await acc.createAccount(T0);
  for (let i = 0; i < 501; i++) acc.addCredits(a, `pack-${i}`, 10);
  const once = a.credits;
  for (let i = 0; i < 501; i++) acc.addCredits(a, `pack-${i}`, 10);
  assert.equal(a.credits, once);
});
