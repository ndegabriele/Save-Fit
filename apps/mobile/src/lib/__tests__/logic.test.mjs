// Pure-logic tests. Run: npm test (node --test with type stripping).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSequence, workoutSeconds } from '../sequence.ts';
import { mergeWorkouts } from '../merge.ts';
import { mergeSides, normalizeDraft, splitSide } from '../normalize.ts';
import { createCommandTracker, parseCommand } from '../voice-words.ts';
import { matchesQuery } from '../search.ts';

let n = 0;
const id = () => `id${++n}`;

const ex = (over = {}) => ({
  id: id(), name: 'Squat', mode: 'time', durationSec: 30, reps: 10, sets: 1, restSec: 10, perSide: false,
  steps: [], cues: [], commonMistakes: [], equipment: [], ...over,
});
const block = (over = {}) => ({ id: id(), title: 'Main', kind: 'main', rounds: 1, restBetweenRoundsSec: 0, exercises: [ex()], ...over });
const workout = (over = {}) => ({
  id: id(), title: 'W', category: 'strength', difficulty: 'beginner', creators: [{ name: 'A' }], equipment: [], targetMuscles: [],
  blocks: [block()], tips: [], assumptions: [], status: 'ready', createdAt: 0, updatedAt: 0, timesCompleted: 0, ...over,
});

test('timed exercise with sets interleaves rests and drops the trailing rest', () => {
  const steps = buildSequence({ blocks: [block({ exercises: [ex({ sets: 3 })] })] });
  assert.deepEqual(steps.map((s) => s.kind), ['work', 'rest', 'work', 'rest', 'work']);
});

test('per-side exercises produce left and right steps', () => {
  const steps = buildSequence({ blocks: [block({ exercises: [ex({ perSide: true, restSec: 0 })] })] });
  assert.deepEqual(steps.map((s) => s.side), ['left', 'right']);
});

test('rounds add a round rest that replaces a shorter set rest', () => {
  const steps = buildSequence({ blocks: [block({ rounds: 2, restBetweenRoundsSec: 60, exercises: [ex({ restSec: 10 })] })] });
  assert.deepEqual(steps.map((s) => `${s.kind}:${s.durationSec}`), ['work:30', 'rest:60', 'work:30']);
  assert.equal(steps[1].next.name, 'Squat');
});

test('reps steps carry the rep count', () => {
  const steps = buildSequence({ blocks: [block({ exercises: [ex({ mode: 'reps', reps: 12, restSec: 0 })] })] });
  assert.equal(steps[0].mode, 'reps');
  assert.equal(steps[0].reps, 12);
});

test('duration estimate counts work, sides, sets and rests, but not a rest after the last move', () => {
  assert.equal(workoutSeconds({ blocks: [block({ exercises: [ex({ sets: 2, perSide: true })] })] }), 2 * 30 * 2 + 10);
});

test('the duration matches what the player runs: back-to-back rests count once (audit 20)', () => {
  // 3 rounds of 20 s, 60 s set rest and 60 s round rest: the player runs 20, 60, 20, 60, 20.
  const w = { blocks: [block({ rounds: 3, restBetweenRoundsSec: 60, exercises: [ex({ durationSec: 20, restSec: 60 })] })] };
  assert.equal(workoutSeconds(w), 180);
});

test('EMOM: one round per interval for the whole time, the rest filling each interval', () => {
  const w = { blocks: [block({ format: 'emom', everySec: 60, timeCapSec: 20 * 60, rounds: 1, exercises: [ex({ durationSec: 20, restSec: 15 })] })] };
  const steps = buildSequence(w);
  const work = steps.filter((s) => s.kind === 'work');
  assert.equal(work.length, 20);
  assert.ok(work.every((s) => s.intervalStart));
  // Only the first interval gets a get-ready lead-in; after that the clock never stops.
  assert.ok(!work[0].noCountdown);
  assert.ok(work.slice(1).every((s) => s.noCountdown));
  const rest = steps.find((s) => s.kind === 'rest');
  assert.equal(rest.fillTo, 60);
  assert.equal(rest.durationSec, 40);
  // No exercise rest inside an EMOM, and the last interval's rest is dropped at the end of the workout.
  assert.equal(steps.length, 39);
  assert.equal(workoutSeconds(w), 20 * 60);
});

test('Tabata: 20 s on, 10 s off for every move, round after round', () => {
  const steps = buildSequence({ blocks: [block({ format: 'tabata', rounds: 8, exercises: [ex({ mode: 'reps', reps: 12, restSec: 45 })] })] });
  const work = steps.filter((s) => s.kind === 'work');
  assert.equal(work.length, 8);
  assert.ok(work.every((s) => s.mode === 'time' && s.durationSec === 20));
  assert.ok(steps.filter((s) => s.kind === 'rest').every((s) => s.durationSec === 10));
  // A 3-2-1 lead-in before the first interval only.
  assert.ok(!work[0].noCountdown);
  assert.ok(work.slice(1).every((s) => s.noCountdown));
});

test('Tabata: a one-sided move alternates sides each round', () => {
  const steps = buildSequence({ blocks: [block({ format: 'tabata', rounds: 8, exercises: [ex({ perSide: true })] })] });
  const sides = steps.filter((s) => s.kind === 'work').map((s) => s.side);
  assert.deepEqual(sides, ['left', 'right', 'left', 'right', 'left', 'right', 'left', 'right']);
});

test('AMRAP and For time take their cap as their length', () => {
  const amrap = { blocks: [block({ format: 'amrap', timeCapSec: 12 * 60, rounds: 4, exercises: [ex({ durationSec: 30, restSec: 0 })] })] };
  assert.equal(workoutSeconds(amrap), 12 * 60);
  const forTime = { blocks: [block({ format: 'for_time', timeCapSec: 60, rounds: 5, exercises: [ex({ durationSec: 30, restSec: 0 })] })] };
  assert.equal(workoutSeconds(forTime), 60);
});

test('a rest before the next part previews that part, with its own video', () => {
  const a = block({ source: { url: 'a' }, exercises: [ex({ restSec: 20 })] });
  const b = block({ source: { url: 'b' }, exercises: [ex({ name: 'Lunge' })] });
  const steps = buildSequence({ blocks: [a, b] });
  const rest = steps.find((s) => s.kind === 'rest');
  assert.equal(rest.block.source.url, 'a');
  assert.equal(rest.nextStep.block.source.url, 'b');
  assert.equal(rest.next.name, 'Lunge');
});

test('imports keep up to 60 rounds', () => {
  const w = normalizeDraft({ blocks: [{ kind: 'main', rounds: 30, exercises: [{ name: 'Burpee' }] }] }, { id: 'w', createdAt: 0 }, id, 0);
  assert.equal(w.blocks[0].rounds, 30);
});

test('merging keeps order, credits every coach and tags block sources', () => {
  const a = workout({ title: 'Warm-up', category: 'mobility', creators: [{ name: 'Maya' }], source: { url: 'a', videoUrl: '/media/a.mp4' } });
  const b = workout({ title: 'HIIT', category: 'hiit', difficulty: 'advanced', creators: [{ name: 'Theo' }], source: { url: 'b', videoUrl: '/media/b.mp4' } });
  const m = mergeWorkouts([a, b], { id: 'm', now: 1, newId: id });
  assert.equal(m.title, 'Warm-up + HIIT');
  assert.equal(m.category, 'mixed');
  assert.equal(m.difficulty, 'advanced');
  assert.deepEqual(m.creators.map((c) => c.name), ['Maya', 'Theo']);
  assert.deepEqual(m.blocks.map((bl) => bl.source.videoUrl), ['/media/a.mp4', '/media/b.mp4']);
  assert.deepEqual(m.blocks.map((bl) => bl.source.creator.name), ['Maya', 'Theo']);
  assert.notEqual(m.blocks[0].id, a.blocks[0].id);
});

test('merging needs two workouts', () => {
  assert.throws(() => mergeWorkouts([workout()], { id: 'm', now: 1, newId: id }));
});

test('normalizeDraft fills defaults, clamps numbers and drops empty blocks', () => {
  const w = normalizeDraft(
    { title: ' Leg day ', category: 'nope', blocks: [{ exercises: [{ name: 'Lunge', mode: 'reps', reps: 9999, sets: 0 }] }, { exercises: [] }] },
    { id: 'x', createdAt: 0 },
    id,
    5,
  );
  assert.equal(w.title, 'Leg day');
  assert.equal(w.category, 'mixed');
  assert.equal(w.blocks.length, 1);
  assert.equal(w.blocks[0].exercises[0].reps, 500);
  assert.equal(w.blocks[0].exercises[0].sets, 1);
  assert.equal(w.status, 'ready');
});

test('normalizeDraft gives every import the same shape', () => {
  const ex = (name, equipment) => ({ name, mode: 'reps', reps: 10, steps: ['a', 'b', 'c', 'd', 'e'], cues: ['x', 'y', 'z'], commonMistakes: ['m', 'm', 'n', 'o'], equipment, load: '  ', tempo: ' 2-1-1 ' });
  const w = normalizeDraft(
    {
      title: 'Arms',
      summary: 'Old servers still send this.',
      equipment: ['Rope'],
      targetMuscles: ['a', 'b', 'c', 'd', 'e', 'f'],
      tips: ['1', '2', '3', '4', '5'],
      blocks: [
        { title: 'Bicep Builder', kind: 'circuit', exercises: [ex('Curl', ['Kettlebell'])] },
        { title: 'Burner', kind: 'circuit', exercises: [ex('Row', ['Kettlebell', 'Mat'])] },
      ],
    },
    { id: 'x', createdAt: 0 },
    id,
    5,
  );
  assert.deepEqual(w.blocks.map((b) => b.title), ['Circuit A', 'Circuit B']);
  assert.deepEqual(w.equipment, ['Kettlebell', 'Mat']);
  assert.equal(w.targetMuscles.length, 4);
  assert.equal(w.tips.length, 3);
  const e = w.blocks[0].exercises[0];
  assert.equal(e.steps.length, 3);
  assert.equal(e.cues.length, 2);
  assert.deepEqual(e.commonMistakes, ['m']);
  // Fields the app no longer has are dropped, so an old server's answer can't bring them back.
  assert.equal('load' in e, false);
  assert.equal('tempo' in e, false);
  assert.equal('summary' in w, false);
});

test('voice commands: the last command word wins, other speech is ignored', () => {
  assert.equal(parseCommand('next'), 'next');
  assert.equal(parseCommand('Okay, pause.'), 'pause');
  assert.equal(parseCommand('go back'), 'previous');
  assert.equal(parseCommand('resume'), 'play');
  assert.equal(parseCommand('Five'), null);
  assert.equal(parseCommand('three, two, one'), null);
});

test('voice commands: one spoken word fires once, however often it is resent', () => {
  const t = createCommandTracker();
  const fired = [];
  const feed = (text, isFinal, at) => {
    const c = t.feed(text, isFinal, at);
    if (c) fired.push(c);
  };
  // iOS: partials grow, then the final arrives seconds later with the same word.
  feed('Next', false, 0);
  feed('Next', false, 300);
  feed('Next.', false, 1500);
  feed('Next', true, 2500);
  assert.deepEqual(fired, ['next']);
  // A second "next" later in the same utterance is a real second command.
  t.reset();
  feed('next', false, 5000);
  feed('next uh', false, 5400);
  feed('next uh next', false, 6500);
  assert.deepEqual(fired, ['next', 'next', 'next']);
  // A revision that drops and re-adds the word doesn't fire again.
  feed('next uh text', false, 7000);
  feed('next uh next', false, 8000);
  assert.deepEqual(fired.length, 3);
  // Two commands in one breath: only the first within the gap.
  t.reset();
  feed('pause', false, 10000);
  feed('pause play', false, 10300);
  assert.deepEqual(fired.slice(3), ['pause']);
});

test('colour themes resolve to the right Uniwind theme', async () => {
  const { resolveTheme, playerTheme } = await import('../palettes.ts');
  assert.deepEqual(resolveTheme('default', 'system', 'dark'), { name: 'system', dark: true });
  assert.deepEqual(resolveTheme('default', 'light', 'dark'), { name: 'light', dark: false });
  assert.deepEqual(resolveTheme('bone', 'system', 'light'), { name: 'bone-light', dark: false });
  assert.deepEqual(resolveTheme('mouse', 'dark', 'light'), { name: 'mouse-dark', dark: true });
  assert.deepEqual(resolveTheme('obsidian', 'light', 'light'), { name: 'obsidian-dim-dark', dark: true });
  assert.deepEqual(resolveTheme('obsidian', 'system', 'dark'), { name: 'obsidian-dark', dark: true });
  assert.equal(playerTheme('default'), 'dark');
  assert.equal(playerTheme('bone'), 'bone-dark');
  assert.deepEqual(resolveTheme('galactic', 'system', 'light'), { name: 'galactic-light', dark: false });
  assert.equal(playerTheme('galactic'), 'galactic-dark');
});

test('distance exercises keep their metres, play as tap-to-finish steps and count towards duration', () => {
  const w = normalizeDraft(
    { blocks: [{ kind: 'main', rounds: 1, exercises: [{ name: 'Ski Erg', mode: 'distance', distanceM: 50, sets: 1, restSec: 0 }, { name: 'Run', mode: 'distance', distanceM: 400, restSec: 0 }] }] },
    { id: 'w', createdAt: 0 },
    id,
    0,
  );
  const [ski, run] = w.blocks[0].exercises;
  assert.equal(ski.mode, 'distance');
  assert.equal(ski.distanceM, 50);
  assert.equal(run.distanceM, 400);
  const steps = buildSequence(w);
  assert.equal(steps[0].kind, 'work');
  assert.equal(steps[0].mode, 'distance');
  assert.equal(steps[0].distanceM, 50);
  // 450 m at ~0.3 s per metre
  assert.equal(workoutSeconds(w), 15 + 120);
});

test('exercise names never carry a side; left then right becomes one each-side move', () => {
  assert.deepEqual(splitSide('Kettlebell Halo Lunge (Right)'), { base: 'Kettlebell Halo Lunge', side: 'right' });
  assert.deepEqual(splitSide('Side Plank - left side'), { base: 'Side Plank', side: 'left' });
  assert.deepEqual(splitSide('Lunge [L]'), { base: 'Lunge', side: 'left' });
  assert.deepEqual(splitSide('Left Leg: Step-Up'), { base: 'Step-Up', side: 'left' });
  assert.deepEqual(splitSide('Side-to-Side Hops'), { base: 'Side-to-Side Hops', side: null });
  assert.deepEqual(splitSide('Single-Leg Deadlift'), { base: 'Single-Leg Deadlift', side: null });
  const ex = (name, perSide = false) => ({ id: name, name, mode: 'time', durationSec: 30, reps: 10, distanceM: 400, sets: 1, restSec: 0, perSide, steps: [], cues: [], commonMistakes: [], equipment: [], clip: null });
  const out = mergeSides([ex('Halo Lunge (Left)'), ex('Halo Lunge (Right)'), ex('Squat'), ex('Plank (Right)', true)]);
  assert.deepEqual(out.map((e) => [e.name, e.perSide]), [['Halo Lunge', true], ['Squat', false], ['Plank', true]]);
});

test('home search matches every word across title, coach, type and exercises', () => {
  const w = { title: 'Morning Flow', category: 'yoga', creators: [{ name: 'Maya Chen', handle: 'maya.moves' }], blocks: [{ exercises: [{ name: 'Kettlebell Halo' }] }] };
  assert.equal(matchesQuery(w, ''), true);
  assert.equal(matchesQuery(w, 'maya kettlebell'), true);
  assert.equal(matchesQuery(w, 'FLOW yoga'), true);
  assert.equal(matchesQuery(w, 'maya squat'), false);
});
