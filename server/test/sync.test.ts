import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'wodstash-sync-'));
process.env.ANTHROPIC_API_KEY ||= 'sk-test';

// An old accounts.json is moved into the database on first start.
const legacy = [{ id: 'old-1', createdAt: 1, tokens: ['h1'], plan: 'free', periodStart: 1, used: 0, credits: 3, creditedTx: [], appleSub: 'apple-old' }];
writeFileSync(path.join(process.env.DATA_DIR, 'accounts.json'), JSON.stringify(legacy));

const acc = await import('../src/accounts.ts');
const sync = await import('../src/sync.ts');
const db = await import('../src/db.ts');

const w = (id: string, title: string) => ({ id, title });

test('accounts.json moves into the database once', async () => {
  const a = await acc.getAccount('old-1');
  assert.equal(a?.credits, 3);
  assert.ok(existsSync(path.join(process.env.DATA_DIR!, 'accounts.json.migrated')));
  assert.ok(!existsSync(path.join(process.env.DATA_DIR!, 'accounts.json')));
});

test('accounts survive a restart (read back from SQLite)', async () => {
  const { account, token } = await acc.createAccount();
  acc.addCredits(account, 'tx', 5);
  await acc.save(account);
  acc.useAccountsFile(path.join(process.env.DATA_DIR!, 'none.json'));
  const again = await acc.accountForToken(token);
  assert.equal(again?.id, account.id);
  assert.equal(again?.credits, 5);
  await acc.deleteAccount(again!);
  acc.useAccountsFile(path.join(process.env.DATA_DIR!, 'none.json'));
  assert.equal(await acc.accountForToken(token), null);
});

test('a change on one phone reaches the other, deletes too', () => {
  sync.pushChanges('A', [{ kind: 'workout', id: 'w1', data: w('w1', 'Legs'), modifiedAt: 1000 }]);
  const first = sync.pullChanges('A', 0);
  assert.equal(first.changes.length, 1);
  assert.deepEqual(first.changes[0]!.data, w('w1', 'Legs'));
  sync.pushChanges('A', [{ kind: 'workout', id: 'w1', data: null, modifiedAt: 2000 }]);
  const next = sync.pullChanges('A', first.cursor);
  assert.equal(next.changes.length, 1);
  assert.equal(next.changes[0]!.data, null);
  // Other accounts see nothing.
  assert.equal(sync.pullChanges('B', 0).changes.length, 0);
});

test('the later change wins; an older one gets the newer version back', () => {
  sync.pushChanges('C', [{ kind: 'workout', id: 'w2', data: w('w2', 'New'), modifiedAt: 5000 }]);
  const res = sync.pushChanges('C', [{ kind: 'workout', id: 'w2', data: w('w2', 'Old'), modifiedAt: 4000 }]);
  assert.equal(res.applied, 0);
  assert.deepEqual(res.newer[0]!.data, w('w2', 'New'));
  // A delete made earlier than an edit doesn't remove it.
  sync.pushChanges('C', [{ kind: 'workout', id: 'w2', data: null, modifiedAt: 4500 }]);
  assert.deepEqual(sync.pullChanges('C', 0).changes[0]!.data, w('w2', 'New'));
});

test('a retried push changes nothing; pages come in order', () => {
  const many = Array.from({ length: 7 }, (_, i) => ({ kind: 'plan' as const, id: `p${i}`, data: { id: `p${i}` }, modifiedAt: 100 + i }));
  sync.pushChanges('D', many);
  assert.equal(sync.pushChanges('D', many).applied, 0);
  const a = sync.pullChanges('D', 0, 4);
  assert.equal(a.changes.length, 4);
  assert.equal(a.more, true);
  const b = sync.pullChanges('D', a.cursor, 4);
  assert.equal(b.changes.length, 3);
  assert.equal(b.more, false);
  assert.deepEqual([...a.changes, ...b.changes].map((c) => c.id), many.map((m) => m.id));
});

test('malformed pushes are refused', () => {
  assert.throws(() => sync.parseChanges({ changes: [{ kind: 'settings', id: 'x', data: null, modifiedAt: 1 }] }), sync.SyncError);
  assert.throws(() => sync.parseChanges({ changes: [{ kind: 'workout', id: '../x', data: null, modifiedAt: 1 }] }), sync.SyncError);
  assert.throws(() => sync.parseChanges({ changes: [{ kind: 'workout', id: 'a', data: { id: 'b' }, modifiedAt: 1 }] }), sync.SyncError);
  assert.equal(sync.parseChanges({ changes: [{ kind: 'session', id: 's1', data: { id: 's1' }, modifiedAt: 9 }] }).length, 1);
});

test('pictures are private per account and go with the account', async () => {
  assert.equal(sync.validFileName('covers/abc.jpg'), true);
  assert.equal(sync.validFileName('../etc/passwd'), false);
  assert.equal(sync.validFileName('covers/../x.jpg'), false);
  await sync.putFile('E', 'covers/abc.jpg', new Uint8Array([1, 2, 3]));
  assert.deepEqual([...(await sync.getFile('E', 'covers/abc.jpg'))!], [1, 2, 3]);
  assert.equal(await sync.getFile('F', 'covers/abc.jpg'), null);
  sync.pushChanges('E', [{ kind: 'workout', id: 'w', data: w('w', 'x'), modifiedAt: 1 }]);
  await sync.deleteLibrary('E');
  assert.equal(await sync.getFile('E', 'covers/abc.jpg'), null);
  assert.equal(sync.pullChanges('E', 0).changes.length, 0);
  assert.ok(db.databaseFile().endsWith('wodstash.db'));
});

test('HTTP: only signed-in accounts sync; two phones on one account see each other’s changes', async () => {
  const { default: app } = await import('../src/index.ts');
  const reg = await app.request('/v1/account/register', { method: 'POST' });
  const { token } = (await reg.json()) as { token: string };
  const h = { 'X-User-Token': token, 'Content-Type': 'application/json' };
  const body = (since: number, changes: unknown[]) => JSON.stringify({ since, changes });
  assert.equal((await app.request('/v1/sync', { method: 'POST', headers: h, body: body(0, []) })).status, 403);

  const a = (await acc.accountForToken(token))!;
  a.appleSub = 'apple-http';
  await acc.save(a);
  // Phone 1 pushes; its own change doesn't come back to it.
  const r1 = (await (await app.request('/v1/sync', { method: 'POST', headers: h, body: body(0, [{ kind: 'workout', id: 'wa', data: w('wa', 'Arms'), modifiedAt: Date.now() }]) })).json()) as {
    changes: unknown[];
    cursor: number;
  };
  assert.equal(r1.changes.length, 0);
  assert.ok(r1.cursor > 0);
  // Phone 2 (same account) gets it.
  const r2 = (await (await app.request('/v1/sync', { method: 'POST', headers: h, body: body(0, []) })).json()) as { changes: { id: string }[] };
  assert.deepEqual(r2.changes.map((c) => c.id), ['wa']);

  const put = await app.request('/v1/sync/files/covers/x1.jpg', { method: 'PUT', headers: { 'X-User-Token': token, 'Content-Type': 'image/jpeg' }, body: new Uint8Array([9, 9]) });
  assert.equal(put.status, 200);
  const got = await app.request('/v1/sync/files/covers/x1.jpg', { headers: { 'X-User-Token': token } });
  assert.deepEqual([...new Uint8Array(await got.arrayBuffer())], [9, 9]);
  assert.equal((await app.request('/v1/sync/files/covers/x1.jpg')).status, 401);

  // Deleting the account deletes the library.
  assert.equal((await app.request('/v1/account', { method: 'DELETE', headers: h })).status, 200);
  assert.equal(sync.pullChanges(a.id, 0).changes.length, 0);
});

test('an account deleted while a slow request held it is not written back', async () => {
  const { account, token } = await acc.createAccount();
  await acc.deleteAccount(account);
  account.credits = 9;
  await acc.save(account);
  acc.useAccountsFile(path.join(process.env.DATA_DIR!, 'none.json'));
  assert.equal(await acc.accountForToken(token), null);
});
