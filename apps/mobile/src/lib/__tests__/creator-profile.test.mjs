import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanHandle, profileLinks } from '../creator-profile.ts';

test('handles lose their @ and must look like a handle', () => {
  assert.equal(cleanHandle('@trainwithmurph'), 'trainwithmurph');
  assert.equal(cleanHandle(' maya.moves '), 'maya.moves');
  assert.equal(cleanHandle('Maya Moves'), null);
  assert.equal(cleanHandle(''), null);
  assert.equal(cleanHandle(null), null);
  assert.equal(cleanHandle('a/b'), null);
});

test('instagram opens its app first, then the web profile', () => {
  assert.deepEqual(profileLinks('instagram', '@trainwithmurph'), {
    app: 'instagram://user?username=trainwithmurph',
    web: 'https://www.instagram.com/trainwithmurph/',
  });
});

test('tiktok and youtube use their web profiles, which open the app when installed', () => {
  assert.deepEqual(profileLinks('tiktok', 'maya'), { app: null, web: 'https://www.tiktok.com/@maya' });
  assert.deepEqual(profileLinks('youtube', '@maya'), { app: null, web: 'https://www.youtube.com/@maya' });
});

test('no link without a known site and a real handle', () => {
  assert.deepEqual(profileLinks('facebook', 'kbmhvadimf'), { app: null, web: 'https://www.facebook.com/kbmhvadimf' });
  assert.equal(profileLinks('other', 'maya'), null);
  assert.equal(profileLinks(null, 'maya'), null);
  assert.equal(profileLinks('instagram', null), null);
});
