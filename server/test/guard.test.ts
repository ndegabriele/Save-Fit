import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// The hosted settings (see fly.toml): server key only, no downloads, accounts required, a daily cap.
process.env.ALLOW_USER_KEYS = 'off';
process.env.ALLOW_DOWNLOADS = 'off';
process.env.REQUIRE_ACCOUNT = 'on';
process.env.DAILY_SPEND_CAP_USD = '1';
process.env.IMPORTS_PER_MINUTE = '2';
process.env.ACCOUNTS_PER_IP_PER_DAY = '3';
delete process.env.ANTHROPIC_API_KEY;
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'wodstash-guard-'));

const guard = await import('../src/guard.ts');
const { default: app } = await import('../src/index.ts');

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

test('RateLimit allows max hits per window, then refuses until the window passes', () => {
  const limit = new guard.RateLimit(2, 1000);
  assert.equal(limit.take('a', 0), true);
  assert.equal(limit.take('a', 10), true);
  assert.equal(limit.take('a', 20), false);
  assert.equal(limit.take('b', 20), true);
  assert.equal(limit.take('a', 1001), true);
  assert.equal(new guard.RateLimit(0, 1000).take('a'), true);
});

test('daily spend adds up, hits the cap, and resets the next UTC day', async () => {
  guard.useSpendFile(path.join(process.env.DATA_DIR!, 'spend-unit.json'));
  const day1 = Date.UTC(2026, 11, 5, 10);
  await guard.addSpend(0.6, day1);
  assert.equal(await guard.overDailyCap(1, day1), false);
  await guard.addSpend(0.5, day1);
  assert.equal(await guard.overDailyCap(1, day1), true);
  assert.equal(await guard.overDailyCap(1, Date.UTC(2026, 11, 6, 0, 1)), false);
  assert.equal(await guard.overDailyCap(0, day1), false);
});

test('hosted server: no server key → 503 (user keys ignored), no account → 401, link downloads closed', async () => {
  const health = (await (await app.request('/health')).json()) as { userKeys: boolean };
  assert.equal(health.userKeys, false);
  // The server's key isn't set, and a user's own key doesn't stand in for it.
  const noKey = await app.request('/v1/imports', json({ text: 'squats' }, { 'X-Anthropic-Key': `sk-ant-${'x'.repeat(30)}` }));
  assert.equal(noKey.status, 503);
  process.env.ANTHROPIC_API_KEY = 'sk-test';
  assert.equal((await app.request('/v1/imports', json({ text: 'squats' }))).status, 401);
  assert.equal((await app.request('/v1/check-key', { method: 'POST', headers: { 'X-Anthropic-Key': `sk-ant-${'x'.repeat(30)}` } })).status, 404);

  const reg = await app.request('/v1/account/register', { method: 'POST' });
  const { token } = (await reg.json()) as { token: string };
  const headers = { 'X-User-Token': token };
  assert.equal((await app.request('/v1/imports', json({ url: 'https://www.instagram.com/reel/abc/' }, headers))).status, 410);
});

test('hosted server: imports are rate limited per account and pause past the daily cap', async () => {
  guard.useSpendFile(path.join(process.env.DATA_DIR!, 'spend-http.json'));
  const reg = await app.request('/v1/account/register', { method: 'POST' });
  const { token } = (await reg.json()) as { token: string };
  const headers = { 'X-User-Token': token };
  // Over the cap: new imports pause with a friendly "busy".
  await guard.addSpend(5);
  const busy = await app.request('/v1/imports', json({ text: 'squats' }, headers));
  assert.equal(busy.status, 503);
  assert.equal(((await busy.json()) as { code: string }).code, 'busy');
  // Two a minute per account: that was the first, this is the second, the third is refused.
  await app.request('/v1/imports', json({ text: 'squats' }, headers));
  const limited = await app.request('/v1/imports', json({ text: 'squats' }, headers));
  assert.equal(limited.status, 429);
});

test('hosted server: new accounts per address are limited', async () => {
  // Three were allowed a day from this address; two were made above.
  assert.equal((await app.request('/v1/account/register', { method: 'POST' })).status, 201);
  assert.equal((await app.request('/v1/account/register', { method: 'POST' })).status, 429);
});
