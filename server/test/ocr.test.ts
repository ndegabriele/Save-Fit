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
