import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askPlan, type Call, fewShotText, plansAgree } from '../src/convert.ts';
import { PlanSchema, type WorkoutPlan } from '../src/schema.ts';

const ex = (name: string, reps = 10) => ({ name, mode: 'reps' as const, reps, sets: 1, restSec: 0, perSide: false, equipment: ['Kettlebell'], clipStartSec: null, clipEndSec: null });
const plan = (rounds: number, moves = [ex('Kettlebell Halo'), ex('Kettlebell Swing', 15)]): WorkoutPlan =>
  PlanSchema.parse({
    isWorkout: true, notWorkoutReason: null, title: 'KB', category: 'strength', difficulty: 'intermediate', equipment: ['Kettlebell'],
    targetMuscles: ['Core', 'Shoulders', 'Glutes', 'Hamstrings'], tips: ['a', 'b', 'c'], assumptions: [], creatorName: null, creatorHandle: null,
    blocks: [{ title: 'Circuit', kind: 'main', rounds, restBetweenRoundsSec: 60, exercises: moves }],
  });

/** A stand-in for the Anthropic client: answers with the given plans in turn and records the models asked. */
function fakeClient(answers: Record<string, WorkoutPlan[]>) {
  const asked: { model: string; system: string }[] = [];
  const client = {
    beta: {
      messages: {
        create: async (req: { model: string; system: { text: string }[] }) => {
          asked.push({ model: req.model, system: req.system[0]!.text });
          const next = answers[req.model]!.shift()!;
          return { model: req.model, stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify(next) }] };
        },
      },
    },
  };
  return { client: client as never, asked };
}

test('plansAgree ignores small name differences but not rounds, amounts or missing moves', () => {
  assert.equal(plansAgree(plan(3), plan(3)), true);
  assert.equal(plansAgree(plan(3), plan(3, [ex('Kettlebell Halo'), ex('Two-Handed Kettlebell Swing', 15)])), true, 'one name differs');
  assert.equal(plansAgree(plan(3), plan(4)), false, 'rounds');
  assert.equal(plansAgree(plan(3), plan(3, [ex('Kettlebell Halo'), ex('Kettlebell Swing', 20)])), false, 'reps');
  assert.equal(plansAgree(plan(3), plan(3, [ex('Kettlebell Halo')])), false, 'a move missing');
  const two = (first: string, second: string) => {
    const p = plan(3, [ex(first)]);
    return { ...p, blocks: [p.blocks[0]!, { ...p.blocks[0]!, rounds: 1, exercises: [ex(second)] }] };
  };
  assert.equal(plansAgree(two('Squat', 'Push-Up'), two('Squat', 'Push-Up')), true);
  assert.equal(plansAgree(two('Squat', 'Push-Up'), two('Push-Up', 'Squat')), false, 'moves swapped between a 3-round and a 1-round block');
});

test('worked examples change the post cache version', async () => {
  const { CACHE_VERSION, cacheVersion } = await import('../src/convert.ts');
  assert.equal(cacheVersion([]), CACHE_VERSION);
  const a = cacheVersion([{ input: 'one', label: plan(3) }]);
  assert.notEqual(a, CACHE_VERSION);
  assert.notEqual(cacheVersion([{ input: 'two', label: plan(3) }]), a);
});

test('ask twice: agreeing answers keep the small model, differing ones go to Sonnet', async () => {
  const same = fakeClient({ 'claude-haiku-5-5': [plan(3), plan(3)] });
  const calls: Call[] = [];
  const a = await askPlan(same.client, [], calls, { model: 'claude-haiku-5-5', escalate: 'claude-sonnet-5-5', check: true });
  assert.equal(a.blocks[0]!.rounds, 3);
  assert.deepEqual(same.asked.map((x) => x.model), ['claude-haiku-5-5', 'claude-haiku-5-5']);

  const differ = fakeClient({ 'claude-haiku-5-5': [plan(3), plan(5)], 'claude-sonnet-5-5': [plan(4)] });
  const b = await askPlan(differ.client, [], [], { model: 'claude-haiku-5-5', escalate: 'claude-sonnet-5-5', check: true, examples: [{ input: 'Caption: 3 rounds', label: plan(3) }] });
  assert.equal(b.blocks[0]!.rounds, 4);
  assert.deepEqual(differ.asked.map((x) => x.model), ['claude-haiku-5-5', 'claude-haiku-5-5', 'claude-sonnet-5-5']);
  assert.match(differ.asked[0]!.system, /Worked examples/, 'Haiku gets the examples');
  assert.doesNotMatch(differ.asked[2]!.system, /Worked examples/, 'Sonnet gets the plain prompt');
});

test('fewShotText is empty without examples and holds each post and workout', () => {
  assert.equal(fewShotText([]), '');
  const t = fewShotText([{ input: 'Caption: 3 rounds of halos', label: plan(3) }]);
  assert.match(t, /<example 1>[\s\S]*3 rounds of halos[\s\S]*"rounds":3/);
});
