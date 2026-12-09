import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatWhisper } from '../src/transcribe.ts';

test('whisper segments become "time: text" lines without sound tags or repeats', () => {
  const raw = [
    '[00:00:00.000 --> 00:00:03.200]   [Music]',
    '[00:00:03.200 --> 00:00:07.500]   You need two dumbbells and a bench.',
    '[00:00:07.500 --> 00:00:09.000]   (upbeat music)',
    '[00:00:12.480 --> 00:00:15.200]   Twelve goblet squats.',
    '[00:00:15.200 --> 00:00:17.000]   Twelve goblet squats.',
    '[00:01:02.000 --> 00:01:05.000]   Rest 30 seconds.',
  ].join('\n');
  assert.equal(formatWhisper(raw), '3.2s: You need two dumbbells and a bench.\n12.5s: Twelve goblet squats.\n62s: Rest 30 seconds.');
});

test('no speech gives null', () => {
  assert.equal(formatWhisper('[00:00:00.000 --> 00:00:30.000]   [Music]\n'), null);
});
