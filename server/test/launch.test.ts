import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// Each test file runs in its own process: point the data folder at a temporary one before loading the server.
const dir = await mkdtemp(path.join(tmpdir(), 'wodstash-launch-'));
process.env.DATA_DIR = dir;
const { createAccount, getAccount, charge } = await import('../src/accounts.ts');
const { recoverInterrupted, deleteJobsOf, jobDir } = await import('../src/jobs.ts');
const { default: app } = await import('../src/index.ts');

const exists = (p: string) => stat(p).then(() => true, () => false);

test('an import cut off by a restart is marked failed and its conversion given back', async () => {
  const { account } = await createAccount();
  const paid = await charge(account);
  assert.equal((await getAccount(account.id))?.used, 1);
  const id = '11111111-1111-4111-8111-111111111111';
  await mkdir(jobDir(id), { recursive: true });
  await writeFile(path.join(jobDir(id), 'job.json'), JSON.stringify({ id, status: 'pending', stage: 'structuring', url: null, text: 'x', createdAt: 0, charge: paid }));
  await mkdir(path.join(dir, 'pending'), { recursive: true });
  await writeFile(path.join(dir, 'pending', id), '');
  assert.equal(await recoverInterrupted(), 1);
  const job = JSON.parse(await readFile(path.join(jobDir(id), 'job.json'), 'utf8'));
  assert.equal(job.status, 'failed');
  assert.equal((await getAccount(account.id))?.used, 0);
  assert.equal(await exists(path.join(dir, 'pending', id)), false);
  // Running it again finds nothing left to do.
  assert.equal(await recoverInterrupted(), 0);
});

test('deleting an account deletes its imports and uploaded videos', async () => {
  const accountId = 'acc-1';
  const ids = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
  for (const id of ids) {
    await mkdir(jobDir(id), { recursive: true });
    await writeFile(path.join(jobDir(id), 'upload.mp4'), 'video');
  }
  await mkdir(path.join(dir, 'owners'), { recursive: true });
  await writeFile(path.join(dir, 'owners', `${accountId}.txt`), ids.join('\n') + '\n');
  assert.equal(await deleteJobsOf(accountId), 2);
  for (const id of ids) assert.equal(await exists(jobDir(id)), false);
});

test('privacy policy and support pages are served for the App Store listing', async () => {
  for (const p of ['/privacy', '/support']) {
    const res = await app.request(p);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Content-Type') ?? '', /text\/html/);
    assert.match(await res.text(), /wodstash/);
  }
});

test('an oversized upload is refused before it is read', async () => {
  const res = await app.request('/v1/imports/upload', { method: 'POST', headers: { 'Content-Length': String(2 * 1024 ** 3), 'Content-Type': 'multipart/form-data; boundary=x' }, body: '' });
  assert.equal(res.status, 413);
});

test('imports made before the owner index existed, and ones moved by Apple sign-in, are deleted with the account', async () => {
  const { backfillOwners, moveJobsTo } = await import('../src/jobs.ts');
  const old = '44444444-4444-4444-8444-444444444444';
  await mkdir(jobDir(old), { recursive: true });
  await writeFile(path.join(jobDir(old), 'job.json'), JSON.stringify({ id: old, status: 'done', charge: { accountId: 'anon-1', kind: 'allowance', periodStart: 0 } }));
  assert.ok((await backfillOwners()) >= 1);
  assert.equal(await backfillOwners(), 0);
  await moveJobsTo('anon-1', 'apple-1');
  assert.equal(await deleteJobsOf('anon-1'), 0);
  assert.equal(await deleteJobsOf('apple-1'), 1);
  assert.equal(await exists(jobDir(old)), false);
});
