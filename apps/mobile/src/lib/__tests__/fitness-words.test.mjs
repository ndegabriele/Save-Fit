import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FITNESS_WORDS, fitnessWords } from '../fitness-words.ts';

test('the word list has no duplicates', () => {
  assert.equal(new Set(FITNESS_WORDS).size, FITNESS_WORDS.length);
});

test('every word comes once before any comes back, and rounds never repeat back to back', () => {
  const next = fitnessWords();
  const n = FITNESS_WORDS.length;
  let prev = '';
  for (let round = 0; round < 20; round++) {
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      const w = next();
      assert.notEqual(w, prev);
      seen.add(w);
      prev = w;
    }
    assert.equal(seen.size, n);
  }
});
