import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRemote, dropDuplicateSamples, emptyState, fingerprint, keptPictures, keyOf, localChanges, looksLikeLostLibrary, otherAccountKeys, withoutKeys } from '../sync-core.ts';

const wk = (id, extra = {}) => ({ id, title: id, status: 'ready', createdAt: 1, updatedAt: 1, timesCompleted: 0, blocks: [], creators: [], ...extra });
const lib = (workouts = [], plans = [], sessions = []) => ({ workouts, plans, sessions });

/** Syncs a phone's changes into its state as if the server took them all. */
function settle(l, state) {
  const { hashes } = localChanges(l, state, 1);
  return { ...state, hashes };
}

test('new, edited and deleted records are sent; unchanged ones are not', () => {
  const a = wk('a');
  let state = settle(lib([a, wk('b')], [{ id: 'p1', workoutId: 'a', date: '2026-12-10', minutes: 600 }]), emptyState());
  const next = lib([{ ...a, favorite: true }, wk('c')], [{ id: 'p1', workoutId: 'a', date: '2026-12-10', minutes: 600 }]);
  const { changes } = localChanges(next, state, 99);
  const byKey = Object.fromEntries(changes.map((c) => [keyOf(c.kind, c.id), c]));
  assert.deepEqual(Object.keys(byKey).sort(), ['workout:a', 'workout:b', 'workout:c']);
  assert.equal(byKey['workout:b'].data, null);
  assert.equal(byKey['workout:a'].data.favorite, true);
  assert.equal(byKey['workout:c'].modifiedAt, 99);
});

test('an import still running stays on the phone, and a synced workout being re-imported is not deleted', () => {
  const state = settle(lib([wk('a')]), emptyState());
  const { changes } = localChanges(lib([wk('a', { status: 'processing', jobId: 'j' }), wk('n', { status: 'processing' })]), state, 5);
  assert.deepEqual(changes, []);
  // The import's job never leaves the phone.
  const done = localChanges(lib([wk('a', { jobId: 'j', jobStage: 'done', title: 'Legs' })]), state, 5).changes[0];
  assert.equal(done.data.jobId, undefined);
  assert.equal(done.data.title, 'Legs');
});

test('the server’s changes go in: new workouts by date, edits replace, deletes remove', () => {
  const local = lib([wk('new', { createdAt: 30 }), wk('old', { createdAt: 10 })]);
  const state = settle(local, emptyState());
  const remote = [
    { kind: 'workout', id: 'mid', data: wk('mid', { createdAt: 20 }), modifiedAt: 5 },
    { kind: 'workout', id: 'old', data: null, modifiedAt: 5 },
    { kind: 'session', id: 's1', data: { id: 's1', workoutId: 'mid', startedAt: 3 }, modifiedAt: 5 },
  ];
  const out = applyRemote(local, remote, state.hashes, { initial: false });
  assert.deepEqual(out.lib.workouts.map((w) => w.id), ['new', 'mid']);
  assert.deepEqual(out.removed.map((w) => w.id), ['old']);
  assert.equal(out.lib.sessions.length, 1);
  // Now in step: nothing to send back.
  assert.deepEqual(localChanges(out.lib, { ...state, hashes: out.hashes }, 9).changes, []);
});

test('an edit made on the phone while the request was out is kept (and sent next)', () => {
  const local = lib([wk('a')]);
  const state = settle(local, emptyState());
  const editedMeanwhile = lib([wk('a', { title: 'Mine' })]);
  const out = applyRemote(editedMeanwhile, [{ kind: 'workout', id: 'a', data: wk('a', { title: 'Theirs' }), modifiedAt: 5 }], state.hashes, { initial: false });
  assert.equal(out.lib.workouts[0].title, 'Mine');
  assert.equal(localChanges(out.lib, { ...state, hashes: out.hashes }, 9).changes.length, 1);
});

test('first sign-in on a phone with workouts: the account’s library comes in, the phone’s own go up, samples aren’t doubled', () => {
  const sample = wk('s-local', { title: 'Morning Mobility Warm-up' });
  const mine = wk('mine');
  const local = lib([sample, mine], [{ id: 'p', workoutId: 's-local', date: '2026-12-11', minutes: 480 }]);
  const remote = [
    { kind: 'workout', id: 's-remote', data: wk('s-remote', { title: 'Morning Mobility Warm-up' }), modifiedAt: 1 },
    { kind: 'workout', id: 'theirs', data: wk('theirs'), modifiedAt: 1 },
  ];
  const deduped = dropDuplicateSamples(local, remote, new Set(['Morning Mobility Warm-up']));
  assert.deepEqual(deduped.workouts.map((w) => w.id), ['mine']);
  assert.equal(deduped.plans[0].workoutId, 's-remote');
  const out = applyRemote(deduped, remote, {}, { initial: true });
  assert.deepEqual(out.lib.workouts.map((w) => w.id).sort(), ['mine', 's-remote', 'theirs']);
  const send = localChanges(out.lib, { ...emptyState(), hashes: out.hashes }, 9).changes.map((c) => keyOf(c.kind, c.id)).sort();
  assert.deepEqual(send, ['plan:p', 'workout:mine']);
});

test('a played sample is the person’s own and is kept', () => {
  const local = lib([wk('x', { title: 'Morning Mobility Warm-up', timesCompleted: 2 })]);
  const remote = [{ kind: 'workout', id: 'y', data: wk('y', { title: 'Morning Mobility Warm-up' }), modifiedAt: 1 }];
  assert.equal(dropDuplicateSamples(local, remote, new Set(['Morning Mobility Warm-up'])).workouts.length, 1);
});

test('kept pictures are found on covers, coaches and stills; fingerprints follow content', () => {
  const w = wk('a', {
    source: { thumbnailUrl: 'local:covers/c.jpg', creator: { name: 'x', avatarUrl: 'local:avatars/a.jpg' } },
    creators: [{ name: 'x', avatarUrl: 'https://cdn/x.jpg' }],
    blocks: [{ exercises: [{ still: 'local:stills/s.jpg' }, { still: null }] }],
  });
  assert.deepEqual(keptPictures(w).sort(), ['local:avatars/a.jpg', 'local:covers/c.jpg', 'local:stills/s.jpg']);
  assert.equal(fingerprint({ a: 1 }), fingerprint({ a: 1 }));
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 2 }));
});

test('a change made offline keeps the time it was first seen across failed rounds, and is cleared once synced', async () => {
  const { settledDirty } = await import('../sync-core.ts');
  let state = settle(lib([wk('a')]), emptyState());
  const edited = lib([wk('a', { title: 'Offline edit' })]);
  const first = localChanges(edited, state, 100);
  assert.equal(first.changes[0].modifiedAt, 100);
  state = { ...state, dirty: first.dirty };
  // The request failed; an hour later it's tried again with the same edit.
  const retry = localChanges(edited, state, 3_600_100);
  assert.equal(retry.changes[0].modifiedAt, 100);
  // Edited again: the newer edit gets the newer time.
  const again = localChanges(lib([wk('a', { title: 'Second' })]), { ...state, dirty: retry.dirty }, 5000);
  assert.equal(again.changes[0].modifiedAt, 5000);
  // Deletes too.
  const del = localChanges(lib([]), state, 200);
  assert.equal(localChanges(lib([]), { ...state, dirty: del.dirty }, 9999).changes[0].modifiedAt, 200);
  // Synced: nothing left waiting.
  assert.deepEqual(settledDirty(retry.dirty, retry.hashes), {});
});

test('a library that lost nearly everything pauses sync instead of deleting it all', () => {
  const full = lib(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => wk(id)), [{ id: 'p1', workoutId: 'a', date: '2026-12-10', minutes: 600 }]);
  const state = settle(full, emptyState());
  // Empty (failed to load) or just the samples back: lost.
  assert.equal(looksLikeLostLibrary(localChanges(lib(), state, 1).changes, state), true);
  // Deleting a couple of workouts is ordinary.
  const two = lib(full.workouts.slice(2), full.plans);
  assert.equal(looksLikeLostLibrary(localChanges(two, state, 1).changes, state), false);
  // A small library emptied by hand is not held up.
  const small = settle(lib([wk('a'), wk('b')]), emptyState());
  assert.equal(looksLikeLostLibrary(localChanges(lib(), small, 1).changes, small), false);
});

test('records another account synced on this phone are found and can be left out', () => {
  const theirs = settle(lib([wk('a'), wk('b')], [], [{ id: 's1', workoutId: 'a' }]), emptyState());
  const phone = lib([wk('a'), wk('b'), wk('guest')], [{ id: 'p9', workoutId: 'guest', date: '2026-12-11', minutes: 600 }], [{ id: 's1', workoutId: 'a' }]);
  const keys = otherAccountKeys(phone, theirs);
  assert.deepEqual([...keys].sort(), ['session:s1', 'workout:a', 'workout:b']);
  const kept = withoutKeys(phone, keys);
  assert.deepEqual(kept.workouts.map((w) => w.id), ['guest']);
  assert.equal(kept.plans.length, 1);
  assert.equal(kept.sessions.length, 0);
  assert.equal(otherAccountKeys(phone, null).size, 0);
});
