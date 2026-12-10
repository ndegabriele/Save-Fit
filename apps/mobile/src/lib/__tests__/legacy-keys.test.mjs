import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyKey, withLegacyKeys } from '../legacy-keys.ts';

const memory = (init) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v), removeItem: async (k) => void m.delete(k) };
};

test('old save-fit names map to the wodstash names', () => {
  assert.equal(legacyKey('wodstash'), 'save-fit');
  assert.equal(legacyKey('wodstash-stream-addresses'), 'save-fit-stream-addresses');
  assert.equal(legacyKey('wodstash-account'), 'savefit-account');
  assert.equal(legacyKey('wodstash-sync:abc'), 'savefit-sync:abc');
  assert.equal(legacyKey('other'), null);
});

test('an existing install keeps its library under the new name', async () => {
  const s = memory({ 'save-fit': '{"workouts":[1]}' });
  const kv = withLegacyKeys(s);
  assert.equal(await kv.getItem('wodstash'), '{"workouts":[1]}');
  assert.equal(s.m.get('wodstash'), '{"workouts":[1]}');
  assert.equal(s.m.has('save-fit'), false);
});

test('the new name wins once it exists', async () => {
  const s = memory({ wodstash: 'new', 'save-fit': 'old' });
  assert.equal(await withLegacyKeys(s).getItem('wodstash'), 'new');
});
