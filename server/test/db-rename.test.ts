import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const dir = mkdtempSync(path.join(tmpdir(), 'wodstash-db-'));
process.env.DATA_DIR = dir;

test('the old savefit.db is moved to wodstash.db and keeps its rows', async () => {
  const old = new DatabaseSync(path.join(dir, 'savefit.db'));
  old.exec('CREATE TABLE kept (v TEXT); INSERT INTO kept VALUES (\'hello\');');
  old.close();
  const db = await import('../src/db.ts');
  assert.ok(db.databaseFile().endsWith('wodstash.db'));
  const row = db.database().prepare('SELECT v FROM kept').get() as { v: string };
  assert.equal(row.v, 'hello');
  assert.equal(existsSync(path.join(dir, 'savefit.db')), false);
});
