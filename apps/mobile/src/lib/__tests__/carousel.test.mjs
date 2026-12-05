import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withItems } from '../normalize.ts';
import { clipVideo, dropStreamAddresses, hasItemVideos, postToFind, withStreamVideo } from '../stream.ts';

// A carousel of a 10 s video, a photo and an 8 s video: the import timed its clips along the two videos
// played one after another, so the second video starts at 10 s.
const POST = 'https://www.instagram.com/p/CAROUSEL1/';
const ITEMS = [{ kind: 'video', d: 10 }, { kind: 'photo' }, { kind: 'video', d: 8 }];
const move = (name, clip) => ({ id: name, name, clip });

test('a carousel’s clips move to the video they were cut from, timed from its start', () => {
  const w = {
    source: { url: POST, streamed: true },
    blocks: [
      {
        source: null,
        exercises: [
          move('in the first video', { start: 2, end: 6 }),
          move('in the second video', { start: 11, end: 15 }),
          move('across the join', { start: 9, end: 12 }),
          move('only a sliver left', { start: 9.98, end: 10.2 }),
          move('no clip', null),
          move('placed already', { start: 1, end: 3, item: 2 }),
        ],
      },
    ],
  };
  const done = withItems(w, POST, ITEMS);
  assert.deepEqual(done.source.items, ITEMS);
  assert.deepEqual(
    done.blocks[0].exercises.map((e) => e.clip),
    [{ start: 2, end: 6, item: 0 }, { start: 1, end: 5, item: 2 }, { start: 9, end: 10, item: 0 }, null, null, { start: 1, end: 3, item: 2 }],
  );
});

test('in a merged workout only the parts from the carousel get its items and placed clips', () => {
  const other = { url: 'https://www.instagram.com/reel/SINGLE1/', streamed: true };
  const w = {
    source: null,
    blocks: [
      { source: { url: POST, streamed: true }, exercises: [move('from the carousel', { start: 12, end: 14 })] },
      { source: other, exercises: [move('from a reel', { start: 12, end: 14 })] },
    ],
  };
  const done = withItems(w, POST, ITEMS);
  assert.deepEqual(done.blocks[0].source.items, ITEMS);
  assert.deepEqual(done.blocks[0].exercises[0].clip, { start: 2, end: 4, item: 2 });
  assert.equal(done.blocks[1], w.blocks[1]);
  assert.equal(done.source, null);
});

test('a post of photos keeps its items and has nothing to place', () => {
  const photos = [{ kind: 'photo' }, { kind: 'photo' }];
  const w = { source: { url: POST, streamed: true }, blocks: [{ source: null, exercises: [move('a', null)] }] };
  const done = withItems(w, POST, photos);
  assert.deepEqual(done.source.items, photos);
  assert.equal(done.blocks[0].exercises[0].clip, null);
  assert.equal(hasItemVideos(done.source), false);
  assert.equal(postToFind(done.source), null);
  assert.equal(withStreamVideo(done.source, () => 'https://cdn.example/v.mp4'), done.source);
});

test('each move plays from its own video of the carousel once the phone knows the addresses', () => {
  const source = { url: POST, streamed: true, items: ITEMS };
  const addresses = ['https://cdn.example/first.mp4', null, 'https://cdn.example/second.mp4'];
  assert.equal(hasItemVideos(source), true);
  assert.equal(postToFind(source), POST);

  // Nothing found yet: no video to play, rather than the wrong one.
  assert.equal(clipVideo({ clip: { start: 1, end: 5, item: 2 } }, source), null);

  const playing = withStreamVideo(source, () => addresses[0], () => addresses);
  assert.equal(playing.videoUrl, addresses[0]);
  assert.deepEqual(playing.itemVideos, addresses);
  assert.equal(clipVideo({ clip: { start: 1, end: 5, item: 2 } }, playing), addresses[2]);
  assert.equal(clipVideo({ clip: { start: 1, end: 5, item: 0 } }, playing), addresses[0]);

  // A single video's clip has no item and plays from the post's one video.
  assert.equal(clipVideo({ clip: { start: 1, end: 5 } }, { url: 'https://www.instagram.com/reel/SINGLE1/', streamed: true, videoUrl: 'https://cdn.example/reel.mp4' }), 'https://cdn.example/reel.mp4');

  // What gets saved never keeps the addresses found on this phone.
  const saved = dropStreamAddresses({ source: playing, blocks: [{ source: playing, exercises: [] }] });
  for (const s of [saved.source, saved.blocks[0].source]) {
    assert.equal('videoUrl' in s, false);
    assert.equal('itemVideos' in s, false);
    assert.deepEqual(s.items, ITEMS);
  }
});
