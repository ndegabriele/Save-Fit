import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadExamples, recordExample } from '../src/dataset.ts';
import { askLocal, expandPlan, parseMini, toMini, type MiniPlan } from '../src/local.ts';
import { averageScores, scorePlan } from '../src/score.ts';

const mini: MiniPlan = {
  isWorkout: true,
  title: 'Leg Burner',
  category: 'hiit',
  difficulty: 'intermediate',
  blocks: [
    {
      kind: 'circuit',
      rounds: 3,
      restBetweenRoundsSec: 60,
      exercises: [
        { name: 'Goblet Squat', mode: 'reps', seconds: null, reps: 12, metres: null, sets: 1, restSec: 0, perSide: false },
        { name: 'Reverse Lunge', mode: 'time', seconds: 40, reps: null, metres: null, sets: 1, restSec: 20, perSide: true },
        { name: 'Ski Erg', mode: 'distance', seconds: null, reps: null, metres: 250, sets: 1, restSec: 0, perSide: false },
      ],
    },
  ],
};

test('expandPlan fills defaults and toMini gives the compact plan back', () => {
  const plan = expandPlan(mini, { uploader: 'Maya', handle: 'maya.moves' });
  assert.equal(plan.blocks[0].title, 'Circuit');
  assert.equal(plan.blocks[0].exercises[1].durationSec, 40);
  assert.equal(plan.blocks[0].exercises[0].reps, 12);
  assert.equal(plan.blocks[0].exercises[2].distanceM, 250);
  assert.equal(plan.blocks[0].exercises[2].reps, null);
  assert.equal(plan.creatorHandle, '@maya.moves');
  assert.deepEqual(toMini(plan), mini);
});

test('parseMini reads JSON with stray text and rejects bad shapes', () => {
  assert.ok(parseMini(`Sure!\n${JSON.stringify(mini)}`).ok);
  assert.equal(parseMini('{"isWorkout": "yes"}').ok, false);
  assert.equal(parseMini('no json').ok, false);
});

test('scorePlan is perfect on itself and drops for wrong numbers and names', () => {
  const gold = expandPlan(mini, { uploader: null, handle: null });
  assert.equal(scorePlan(gold, gold).overall, 1);

  const wrong = structuredClone(mini);
  wrong.blocks[0].exercises[0].reps = 15; // wrong amount
  wrong.blocks[0].exercises[1].name = 'Jumping Jack'; // wrong exercise
  wrong.blocks[0].rounds = 4;
  const s = scorePlan(expandPlan(wrong, { uploader: null, handle: null }), gold);
  assert.equal(Math.round(s.names * 100), 67);
  assert.equal(s.amount, 0.5); // squat reps wrong, ski distance right
  assert.equal(s.rounds, 0);
  assert.ok(s.overall < 1);

  // Plural and word order don't matter for names.
  const renamed = structuredClone(mini);
  renamed.blocks[0].exercises[0].name = 'squats goblet';
  assert.equal(scorePlan(expandPlan(renamed, { uploader: null, handle: null }), gold).names, 1);

  assert.equal(averageScores([scorePlan(gold, gold), scorePlan(gold, gold)]).names, 1);
});

test('askLocal sends a JSON schema to llama-server and validates the answer', async () => {
  let seen: Record<string, unknown> = {};
  const replies = ['not json', JSON.stringify(mini)];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      seen = JSON.parse(body);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ model: 'tiny', choices: [{ message: { content: `<think></think>${replies.shift()}` } }], usage: { prompt_tokens: 100, completion_tokens: 50 } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as { port: number };
  try {
    const r = await askLocal('Caption: 3 rounds', { url: `http://127.0.0.1:${port}` });
    assert.deepEqual(r.plan, mini); // first reply was unreadable, so it asked again
    assert.equal(r.outputTokens, 50);
    assert.equal((seen.response_format as { type: string }).type, 'json_schema');
    assert.equal(seen.temperature, 0);
  } finally {
    server.close();
  }
});

test('askLocal explains when llama-server is not running', async () => {
  await assert.rejects(askLocal('x', { url: 'http://127.0.0.1:9' }), /isn't reachable/);
});

test('recordExample saves workouts only, and loadExamples reads them back', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'wodstash-'));
  const label = expandPlan(mini, { uploader: null, handle: null });
  await recordExample(dir, { input: 'Caption: legs', frames: 12, label, model: 'claude-sonnet-5-5', sourceUrl: null });
  await recordExample(dir, { input: 'Caption: cat', frames: 3, label: { ...label, isWorkout: false }, model: 'claude-sonnet-5-5', sourceUrl: null });
  const all = await loadExamples(dir);
  assert.equal(all.length, 1);
  assert.equal(all[0].input, 'Caption: legs');
  const file = await readFile(path.join(dir, 'dataset', `${all[0].id}.json`), 'utf8');
  assert.ok(!file.includes('base64'));
});

test('scorePlan byPosition compares numbers of renamed moves, and aliases count as the same name', () => {
  const gold = expandPlan(mini, { uploader: null, handle: null });
  const renamed = structuredClone(mini);
  renamed.blocks[0].exercises[1].name = 'Jumping Jack';
  const pred = expandPlan(renamed, { uploader: null, handle: null });
  const strict = scorePlan(pred, gold);
  const loose = scorePlan(pred, gold, { byPosition: true });
  assert.equal(loose.names, strict.names, 'names are scored on name matches only');
  assert.equal(loose.amount, 1, 'the renamed move is paired by place and its numbers match');
  const goldName = mini.blocks[0].exercises[1].name;
  assert.equal(scorePlan(pred, gold, { aliases: { [goldName]: ['Jumping Jack'] } }).names, 1);
});

test('an AMRAP is judged by its format and time cap, not by the estimated rounds', () => {
  const gold = expandPlan(mini, { uploader: null, handle: null });
  Object.assign(gold.blocks[0], { format: 'amrap', timeCapSec: 1200, everySec: null, rounds: 1 });
  const guess = structuredClone(gold);
  guess.blocks[0].rounds = 8;
  assert.equal(scorePlan(guess, gold).rounds, 1);
  guess.blocks[0].timeCapSec = 1800;
  assert.equal(scorePlan(guess, gold).rounds, 0);
  const plain = structuredClone(gold);
  plain.blocks[0].format = null;
  assert.equal(scorePlan(plain, gold).rounds, 0);
  // Answers saved before formats existed still compare rounds only.
  const legacy = expandPlan(mini, { uploader: null, handle: null });
  assert.equal(scorePlan({ ...legacy, blocks: [{ ...legacy.blocks[0], format: 'amrap' }] }, legacy).rounds, 1);
});
