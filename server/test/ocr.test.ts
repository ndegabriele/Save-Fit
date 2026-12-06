import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanOcrLines, formatOcr } from '../src/ocr.ts';

test('OCR keeps workout text and drops noise', () => {
  const lines = cleanOcrLines('Pulse to Jump Squats\n  x10   reps \n~~|\\//\n@#%&*\n50m Ski\nee\n40s ON / 20s OFF\n');
  assert.deepEqual(lines, ['Pulse to Jump Squats', 'x10 reps', '50m Ski', '40s ON / 20s OFF']);
});

test('OCR skips frames that repeat the previous text', () => {
  const out = formatOcr([
    { t: 1, lines: ['Squats', 'x10'] },
    { t: 2, lines: ['SQUATS', 'x10'] },
    { t: 3, lines: [] },
    { t: 4, lines: ['Lunges'] },
  ]);
  assert.equal(out, '1s: Squats | x10\n4s: Lunges');
  assert.equal(formatOcr([{ t: 0, lines: [] }]), null);
});

test('vision chat puts the frames first, then their times and the post, the same as training', async () => {
  const { visionChatFor, visionTrainingChat } = await import('../src/local.ts');
  const chat = visionChatFor('Caption: squats', [{ t: 2, data: Buffer.from('jpg') }]);
  const parts = chat[1]!.content as { type: string; text?: string; image_url?: { url: string } }[];
  assert.equal(parts[0]!.image_url!.url, `data:image/jpeg;base64,${Buffer.from('jpg').toString('base64')}`);
  assert.equal(parts[1]!.text, 'The images are frames from the video, at 2s.\n\nCaption: squats\n\nWrite the workout as JSON.');
  assert.equal(visionTrainingChat('Caption: squats', [{ t: 2 }])[1]!.content, parts[1]!.text);
});
