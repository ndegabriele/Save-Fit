import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { stillForClaude, type Media } from './media.ts';
import { z } from 'zod';
import { refineClips } from './clips.ts';
import { EDGE_PROMPT, EdgeAnswerSchema, refineEdges } from './edges.ts';
import { cleanSourceUrl, recordExample } from './dataset.ts';
import { addSpend } from './guard.ts';
import { hasOwnNotes, postKey, readCached, shareInFlight, writeCached } from './post-cache.ts';
import { askOpenRouterJson, resolveOpenRouter } from './openrouter.ts';
import { exerciseKey, lookup, remember, type LibraryEntry } from './library.ts';
import { scorePlan } from './score.ts';
import { CoachingBatchSchema, PlanSchema, WorkoutSchema, type ClaudeWorkout, type ExerciseCoaching, type WorkoutPlan } from './schema.ts';

export const jsonInstructions = (schema: z.ZodType) => `

Answer with one JSON object and nothing else (no prose, no code fences). It must match this JSON Schema exactly, using null for unknown nullable fields:
${JSON.stringify(z.toJSONSchema(schema))}`;

/** Pulls the JSON object out of Claude's reply and validates it against a schema. */
export function parseJson<S extends z.ZodType>(text: string, schema: S): { ok: true; value: z.infer<S> } | { ok: false; error: string } {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, error: 'no JSON object found' };
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch (e) {
    return { ok: false, error: `invalid JSON (${(e as Error).message})` };
  }
  const parsed = schema.safeParse(data);
  if (parsed.success) return { ok: true, value: parsed.data };
  return { ok: false, error: z.prettifyError(parsed.error).slice(0, 1500) };
}

/** A whole workout (kept for tests and old callers). */
export function parseWorkout(text: string): { ok: true; workout: ClaudeWorkout } | { ok: false; error: string } {
  const r = parseJson(text, WorkoutSchema);
  return r.ok ? { ok: true, workout: r.value } : r;
}

/**
 * Each request uses the caller's own key (sent by the app, kept only in memory for the job).
 * ANTHROPIC_API_KEY in .env is an optional fallback for a self-hosted server.
 */
export function claudeClient(apiKey?: string | null): Anthropic {
  const key = apiKey || process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('No Claude API key. Add yours in the app: Settings → AI account.');
  return new Anthropic({ apiKey: key });
}

/** Cheap check that a key works (no tokens used). */
export async function checkKey(apiKey: string): Promise<void> {
  await claudeClient(apiKey).models.retrieve(MODEL);
}

// Sonnet 5.5 by default: about half the cost of Opus 5.5 per import (Nick, 2026-11-28).
export const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
// Writes the how-to for exercises the library doesn't have yet: plain text in, short text out,
// no video, so the small model does it well at a twentieth of the price.
export const COACH_MODEL = process.env.CLAUDE_COACH_MODEL || 'claude-haiku-5-5';
/**
 * Asked when the main model can't give a usable answer (a refusal, or JSON that still doesn't match
 * after one fix). Defaults to Sonnet when the main model is Haiku, so a cheap first try never fails
 * an import that Sonnet could do. CLAUDE_ESCALATE_MODEL=off turns it off.
 */
export const ESCALATE_MODEL = ((m) => (m === 'off' ? null : m))(process.env.CLAUDE_ESCALATE_MODEL || (/haiku/.test(MODEL) ? 'claude-sonnet-5-5' : 'off'));
/** Effort for the escalation model (Sonnet's usual medium), whatever the main model's effort is. */
export const ESCALATE_EFFORT = (process.env.CLAUDE_ESCALATE_EFFORT || 'medium') as 'low' | 'medium' | 'high';
/** Haiku has no server-side refusal fallback: sending the fallbacks list there is a 400. */
export const hasServerFallback = (model: string) => !/haiku/.test(model);

/** List prices in $ per million tokens (input, output, cache read), for the per-import cost line in the log. */
const PRICES: Record<string, [number, number, number]> = {
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-sonnet-5': [2, 10, 0.2],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
};

export interface Call {
  model: string;
  /** Uncached input, including cache writes (billed at 1.25x). */
  input: number;
  cacheWrite?: number;
  cacheRead?: number;
  output: number;
  /** What the call cost when the provider says so (OpenRouter), instead of the price table. */
  cost?: number;
}

/** Adds up what one import used and prints it with its approximate cost. Never logs the key or content. */
export function logCost(calls: Call[], label: string): number {
  if (!calls.length) return 0;
  const input = calls.reduce((n, c) => n + c.input + (c.cacheRead ?? 0), 0);
  const output = calls.reduce((n, c) => n + c.output, 0);
  const cached = calls.reduce((n, c) => n + (c.cacheRead ?? 0), 0);
  let cost = 0;
  let known = true;
  const parts: string[] = [];
  for (const c of calls) {
    const price = PRICES[c.model.replace(/-\d{8}$/, '')];
    const one = c.cost ?? (price ? (c.input * price[0] + (c.cacheWrite ?? 0) * price[0] * 0.25 + (c.cacheRead ?? 0) * price[2] + c.output * price[1]) / 1e6 : 0);
    if (!price && c.cost === undefined) known = false;
    cost += one;
    parts.push(`${c.model.replace(/^claude-/, '')} ${(c.input + (c.cacheRead ?? 0)).toLocaleString('en-US')} in / ${c.output.toLocaleString('en-US')} out${price || c.cost !== undefined ? ` $${one.toFixed(3)}` : ''}`);
  }
  const models = [...new Set(calls.map((c) => c.model))].join(', ');
  const money = known ? `≈ $${cost.toFixed(3)}` : '(cost unknown for this model)';
  const n = calls.length;
  const cache = cached ? ` (${cached.toLocaleString('en-US')} from cache)` : '';
  console.log(`[cost] ${label}: ${models}, ${n} call${n > 1 ? 's' : ''}, ${input.toLocaleString('en-US')} in${cache} + ${output.toLocaleString('en-US')} out tokens ${money}`);
  // Each call on its own: model, input / output tokens and what it cost.
  if (n > 1) console.log(`[cost]   per call: ${parts.join(' · ')}`);
  return cost;
}

export const EFFORT = (process.env.CLAUDE_EFFORT || 'medium') as 'low' | 'medium' | 'high';

/**
 * VIDEO_MODEL: another company's model for the video call, through OpenRouter (needs OPENROUTER_API_KEY),
 * e.g. "luna" (OpenAI GPT-6 Luna) or "or/<openrouter id>". Claude (MODEL) answers when it fails.
 * Unset: Claude only. VIDEO_EFFORT: its reasoning effort (low by default: as good as medium in model-test, faster).
 */
export const VIDEO_MODEL = process.env.VIDEO_MODEL?.trim() || null;
export const VIDEO_EFFORT = (process.env.VIDEO_EFFORT || 'low') as 'low' | 'medium' | 'high';

/** The video call: what the workout is. How to do each exercise comes from the library (see coach()). */
export const SYSTEM_PROMPT = `You are an elite coach across every kind of training: strength & conditioning, bodybuilding, HIIT and CrossFit-style conditioning, running, rowing and cycling, yoga, Pilates, mobility and stretching, calisthenics, kettlebells and combat sports. You turn social-media workout posts (Instagram reels, TikToks, Shorts, Facebook videos) into clear, structured workouts that someone can follow on their phone with a timer. First recognise which style the post is, then keep its structure faithfully; the same post must always come out the same way, whichever platform it came from.

You receive the post's caption, title and creator, sometimes captions/subtitles of what is said, the times where the video cuts to a new shot, and frames sampled from the video with their timestamps. Combine all of them: captions often list exercises and numbers, while frames show the movements, equipment and on-screen text (read overlaid text carefully, it often holds sets, reps and timings).

How to structure it:
- Split the routine into blocks in the order performed: warm-up, main/circuit blocks, finisher, cool-down. Only create blocks the post actually contains; a single circuit is fine.
- A circuit done N times is ONE block with rounds = N, each exercise sets = 1. Straight sets ("3 x 10") use sets on the exercise and rounds = 1.
- mode "time" for intervals, holds and anything given in seconds; mode "reps" when the target is a rep count; mode "distance" when the target is a distance ("50m ski", "400m run", "1km row", "20m sled push"), with distanceM in metres. A distance is never a rep count.
- perSide = true only when the move is done on one side for all its reps/time and then repeated on the other side ("10 each leg", "30s per side"), with reps/time per side. Alternating and side-to-side moves (alternating lunges, side-to-side hops, Russian twists, halos going both ways, skaters) are perSide = false, with the total count.
- Never put a side in an exercise name (no "(Left)", "Right", "- L"): the app shows the side itself. When the video shows the left side and then the right as separate parts, write ONE exercise with perSide = true.
- Use the creator's numbers exactly when stated. When something is missing, choose sensible coaching defaults (e.g. 40s work / 20s rest for HIIT, 3 x 10-12 with 60s rest for hypertrophy, 30-45s holds for stretches) and add a short line to "assumptions" saying what you guessed, so the user can check it.
- Rest is never an exercise: never add a move called "Rest" (or "Break", "Recover"). Rest goes in restSec after a set or restBetweenRoundsSec after a round.
- Name exercises with their standard, specific names including the equipment ("Dumbbell Romanian Deadlift", not "RDL" or "Deadlift"). The name is used to look up how-to steps, so it must say exactly which movement it is.
- Set clipStartSec/clipEndSec to the part of the video that shows ONLY that exercise. The clip loops on the user's screen while they do the move, so it must never include the end of the previous move, a transition or the start of the next one. Each frame is labelled with the shot it belongs to:
  - When the move fills whole shots, start at the first of those shots' start and end at the last one's end (the scene cuts).
  - When one shot holds several moves (filmed in one take), start at the first frame that clearly shows this move and end at the last frame that clearly shows it. When unsure, keep the tighter range: a slightly shorter clip is fine, a clip with part of another move is not.
  - When only one frame clearly shows the move, give that frame's time for both clipStartSec and clipEndSec: the clip is widened around it afterwards. Leave both null only if no frame shows the move on its own.
  - Some posts are carousels: pictures labelled "Photo N of the post", and/or several videos (slides) played one after another, each frame labelled with its video. A photo often names one exercise and its numbers, so use it, but clips only ever come from video frames: a move shown only in a photo has null clip times.
  - In a carousel with several videos, set clipVideo for every exercise to the video that shows it (1 for the first video, 2 for the second…). Coaches usually give each exercise its own video: then the clip is that whole video, so leave clipStartSec and clipEndSec null. Only when one video shows several moves, also give clipStartSec/clipEndSec for this move, using the "Frame at" times. Leave clipVideo null for a move no video shows.
- Write for the user directly, in plain English, without hashtags or emojis. Keep the creator's original intent; don't invent extra exercises.
- Credit the creator (creatorName, creatorHandle) from the metadata or what the video shows.
- Every workout has the same shape, so the app can show them all the same way. Always fill every field; never leave one null or empty when it can be reasoned out:
  - targetMuscles: the 4 main groups. tips: exactly 3.
  - Each exercise: its equipment as seen in the video. Don't write a workout description or per-exercise notes; the app doesn't show them.
  - Block titles are the standard names for their kind ("Warm-up", "Main set", "Circuit", "Finisher", "Cool-down"), not the creator's nicknames.
  - Put only real guesses in assumptions (numbers you had to choose). Leave it empty when the post states everything.
- Some videos are filmed by the user themselves. They often say the exercises, numbers and equipment out loud: trust what they say (and their notes) over what you guess from the frames, and use the times in the transcript to place clips. Leave creatorName and creatorHandle null.
- Training styles, mapped onto this format:
  - Supersets and giant sets: one block per pairing, rounds = the sets, each exercise sets = 1 with restSec 0, and the rest after the pairing as restBetweenRoundsSec.
  - Timed formats: when the post runs a part against the clock, set the block's format, timeCapSec and everySec so the app can say so. Coaches use many words for these:
    - format "amrap": "AMRAP", "as many rounds (or reps) as possible", "set a N minute timer and repeat until it ends", "complete as many quality rounds as you can in N min", "rounds for quality in N min". timeCapSec = the time. Each move keeps its reps with restSec 0, and rounds = a realistic estimate of what fits in the time (about how long one round takes at a steady pace), with an assumption saying it is an estimate.
    - format "emom": "EMOM", "every minute on the minute", "E2MOM"/"E3MOM", "every N minutes for M minutes", "one round every 3 minutes", "Death by". everySec = the interval (60 unless stated), rounds = how many intervals fit (timeCapSec / everySec), timeCapSec = the total time. Each move in mode "reps" with restSec set so the work fills each interval (about 2-3 s per rep), with an assumption saying so. Alternating EMOMs list each interval's move in order.
    - format "for_time": "for time", "RFT"/"rounds for time", chippers, "time cap". rounds as written, timeCapSec = the cap if stated.
    - format "tabata": Tabata intervals (see below).
    - Otherwise format, timeCapSec and everySec are null: plain rounds, straight sets and circuits with a stated number of rounds are not a timed format. A workout's length in a title or hook ("try this 30-minute workout", "7-minute morning routine") is not a time cap either: use a format only when the post says how the clock runs the rounds (as many as possible, every N minutes, for time).
  - Round ranges ("2 to 3 rounds", "3-4 rounds"): use the higher number.
  - Tabata: format "tabata", mode "time", durationSec 20, restSec 10, 8 rounds unless stated otherwise.
  - "For time", chippers and ladders: reps as written, restSec 0. A ladder or pyramid (10-8-6) is the same exercise as separate sets in order, each with its reps.
  - Yoga, Pilates, stretching and mobility: each pose or drill in mode "time" (a hold, or about 5 s per breath when breaths are counted), standard pose names ("Downward-Facing Dog", "Pigeon Pose"), perSide for one-sided poses; category "mobility" unless it is mainly core work.
  - Running, rowing, cycling and swimming: intervals in mode "distance" or "time" as stated, with the easy/recovery parts as their own rest, warm-up and cool-down as their own blocks; category "cardio".
  - Boxing, kickboxing and other combat drills: rounds of mode "time" (3 min with 60 s rest when not stated), named by the combination or drill ("Jab-Cross-Hook Combo").
  - Calisthenics skills: holds (L-sit, handstand, plank) in mode "time", dynamic moves in mode "reps".
- Category: always exactly one of the six, chosen by what most of the workout is:
  - "strength": lifting for sets of reps (barbell, dumbbell, machines, bodybuilding splits, kettlebell strength work like heavy swings for sets, weighted or bodyweight calisthenics strength like pull-ups, dips, push-ups for sets).
  - "hiit": conditioning against the clock: CrossFit-style WODs, EMOMs, AMRAPs, Tabata, circuits, kettlebell flows done for time, boxing, kickboxing and other combat rounds, jump-rope intervals.
  - "cardio": steady or interval running, rowing, cycling, swimming, walking, stair climbing.
  - "mobility": yoga, stretching, mobility drills, foam rolling, Pilates that is mostly full-body flow.
  - "core": mainly abs and core (ab circuits, plank series, core-focused Pilates).
  - "mixed": only when no single style is clearly the main part (for example half strength sets, half a run).
- If the post isn't a workout at all, set isWorkout = false, explain briefly in notWorkoutReason, and return empty blocks.`;

/** The library call: generic how-to for named exercises. Text only, short answers. */
export const COACH_PROMPT = `You are an experienced strength & conditioning coach writing the how-to cards of a workout app. For each exercise you are given, write how a beginner does it safely in as few words as possible: 3 short steps, 2 form cues and 1 mistake to avoid. Nothing else. Follow the length limits in the schema exactly; shorter is better. Plain English, no emojis. Return one entry per exercise, with the name exactly as given.`;

type Client = Anthropic;

/**
 * One JSON answer from Claude, validated with Zod. No constrained decoding: the workout schema is
 * too big for a strict JSON grammar ("compiled grammar is too large"), so Claude writes JSON against
 * the schema in the system prompt and is asked once for a fix if it doesn't match.
 * The system prompt is cached, so imports close together pay a tenth for it.
 */
export async function askJson<S extends z.ZodType>(
  client: Client,
  opts: { model: string; system: string; content: Anthropic.Beta.BetaContentBlockParam[]; schema: S; effort: 'low' | 'medium' | 'high'; maxTokens: number; serverFallback: boolean },
  calls: Call[],
): Promise<z.infer<S>> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: opts.content }];
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.beta.messages.create({
      model: opts.model,
      max_tokens: opts.maxTokens,
      // Haiku has no server-side fallback, and a fallbacks list is a 400 there.
      ...(opts.serverFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      thinking: { type: 'adaptive' },
      system: [{ type: 'text', text: opts.system + jsonInstructions(opts.schema), cache_control: { type: 'ephemeral' } }],
      output_config: { effort: opts.effort },
      messages,
    });
    const u = response.usage;
    calls.push({
      model: response.model,
      input: u.input_tokens + (u.cache_creation_input_tokens ?? 0),
      cacheWrite: u.cache_creation_input_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      output: u.output_tokens,
    });
    if (response.stop_reason === 'refusal') throw new Error('The AI declined to process this post.');
    if (response.stop_reason === 'max_tokens') throw new Error('The workout was too long to process in one go.');
    const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    const result = parseJson(text, opts.schema);
    if (result.ok) return result.value;
    lastError = result.error;
    messages.push({ role: 'assistant', content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
    messages.push({ role: 'user', content: `That JSON doesn't match the schema: ${result.error}\nReply with the complete corrected JSON only.` });
  }
  console.warn(`[convert] invalid JSON after retry: ${lastError.slice(0, 300)}`);
  throw new Error('The AI returned an unreadable answer. Try again.');
}

const EMPTY_COACHING: ExerciseCoaching = { steps: [], cues: [], commonMistakes: [] };

/**
 * How to do each exercise in the plan: from the library when it's there, otherwise written once by
 * the small model (the main model if that fails) and saved for next time. Never fails the import:
 * an exercise without a how-to still plays.
 */
export async function coach(client: Client | null, plan: WorkoutPlan, dataDir: string, calls: Call[]): Promise<Map<string, ExerciseCoaching>> {
  const exercises = plan.blocks.flatMap((b) => b.exercises);
  const byKey = new Map(exercises.map((e) => [exerciseKey(e.name), e] as const));
  const known: Map<string, ExerciseCoaching> = await lookup(dataDir, [...byKey.values()].map((e) => e.name));
  const missing = [...byKey.entries()].filter(([k]) => !known.has(k)).map(([, e]) => e);
  // No client (local engine): only what the library already has; the rest plays without a how-to.
  if (!missing.length || !client) return known;

  const list = missing.map((e) => `- ${e.name}${e.equipment.length ? ` (equipment: ${e.equipment.join(', ')})` : ''}`).join('\n');
  const content: Anthropic.Beta.BetaContentBlockParam[] = [{ type: 'text', text: `Exercises:\n${list}` }];
  for (const model of [...new Set([COACH_MODEL, MODEL])]) {
    try {
      const batch = await askJson(client, { model, system: COACH_PROMPT, content, schema: CoachingBatchSchema, effort: 'low', maxTokens: 8000, serverFallback: hasServerFallback(model) }, calls);
      const fresh: LibraryEntry[] = [];
      for (const { name, ...coaching } of batch.exercises) {
        const key = exerciseKey(name);
        const original = byKey.get(key);
        if (!original || known.has(key) || !coaching.steps.length) continue;
        known.set(key, coaching);
        fresh.push({ ...coaching, name: original.name, model, savedAt: Date.now() });
      }
      await remember(dataDir, fresh);
      console.log(`[library] ${byKey.size - missing.length} of ${byKey.size} exercises from the library, ${fresh.length} new`);
      return known;
    } catch (e) {
      console.warn(`[library] ${model} couldn't write exercise how-tos: ${(e as Error).message}`);
    }
  }
  return known;
}

/**
 * Everything about the post that is text: link, creator, caption, scene cuts, subtitles and the
 * text printed on the video.
 * Claude gets this plus frames; the small local model gets only this, and the dataset stores it
 * as the input a small model has to learn from.
 */
/** Heading of the OCR section, so old examples can be told apart from new ones. */
export const ON_SCREEN_HEADING = 'On-screen text (read from the video at each time, may have typos):';

export function describePost(media: Media, extraText: string | null, sourceUrl: string | null): string {
  return [
    sourceUrl ? `Link: ${sourceUrl}` : null,
    media.ownVideo ? 'Source: a video the user filmed themselves (not a social post).' : `Platform: ${media.platform}`,
    media.uploader ? `Creator: ${media.uploader}${media.handle ? ` (@${media.handle.replace(/^@/, '')})` : ''}` : null,
    media.title ? `Title: ${media.title}` : null,
    media.duration ? `Video length: ${Math.round(media.duration)}s` : null,
    media.itemStarts?.length ? `A carousel of ${media.itemStarts.length + 1} videos played one after another: ${slideSpans(media).map((v, i) => `video ${i + 1} from ${v.start}s to ${v.end}s`).join(', ')}` : null,
    media.cuts.length ? `Scene cuts at (s): ${media.cuts.join(', ')}` : null,
    media.photos?.length ? `Photos in the post: ${media.photos.length}${media.frames.length ? ', besides the video' : ', and no video'}` : null,
    media.caption ? `Caption:\n${media.caption}` : null,
    extraText ? `Text the user shared or added:\n${extraText}` : null,
    media.subtitles ? `${media.ownVideo ? 'What the user says in the video (transcribed, with times; may have typos)' : 'Spoken/subtitle text'}:\n${media.subtitles}` : null,
    media.onScreenText ? `${ON_SCREEN_HEADING}\n${media.onScreenText}` : null,
    media.photoText ? `Text on the post's photos (may have typos):\n${media.photoText}` : null,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Where each of a carousel's videos runs along the stills' one timeline. Empty for any other post. */
export function slideSpans(media: Pick<Media, 'itemStarts' | 'duration'>): { start: number; end: number }[] {
  const starts = media.itemStarts ?? [];
  if (!starts.length) return [];
  const edges = [0, ...starts, media.duration ?? starts.at(-1)! + 60];
  return edges.slice(1).map((end, i) => ({ start: Math.round(edges[i]! * 100) / 100, end: Math.round(end * 100) / 100 }));
}

/**
 * A carousel's clips from the video Claude named for each move: the whole video when it gave no times
 * (or times outside that video), else its times. Times are along the videos played one after another,
 * which the phone turns into times in each video.
 */
export function slideClips<P extends { blocks: { exercises: { clipVideo?: number | null; clipStartSec?: number | null; clipEndSec?: number | null }[] }[] }>(plan: P, media: Pick<Media, 'itemStarts' | 'duration'>): P {
  const spans = slideSpans(media);
  if (!spans.length) return plan;
  const EDGE = 0.05;
  return {
    ...plan,
    blocks: plan.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((e) => {
        const span = e.clipVideo != null && Number.isInteger(e.clipVideo) ? spans[e.clipVideo - 1] : undefined;
        if (!span) return e;
        const whole = { ...e, clipStartSec: Math.round((span.start + EDGE) * 100) / 100, clipEndSec: Math.round((span.end - EDGE) * 100) / 100 };
        if (e.clipStartSec == null || e.clipEndSec == null) return whole;
        // Times in that video (a part of it, as tidied against the other moves): kept, never widened.
        if (e.clipEndSec > span.start && e.clipStartSec < span.end) return { ...e, clipStartSec: Math.max(span.start + EDGE, e.clipStartSec), clipEndSec: Math.min(span.end - EDGE, e.clipEndSec) };
        // Times in another video than the one named: the named video wins.
        return whole;
      }),
    })),
  };
}

/** " (shot 3: 8.2s to 14.6s)": which shot a frame is in, so clip edges can follow the cuts. */
export function shotLabel(t: number, media: Pick<Media, 'cuts' | 'duration' | 'itemStarts'>): string {
  const spans = slideSpans(media);
  if (spans.length) {
    const found = spans.findIndex((v) => t < v.end);
    const k = found < 0 ? spans.length - 1 : found;
    return ` (video ${k + 1} of the post, ${Math.round((t - spans[k]!.start) * 10) / 10}s into it)`;
  }
  if (!media.cuts.length) return '';
  const edges = [0, ...media.cuts, media.duration ?? Infinity];
  const i = edges.findIndex((e, k) => k > 0 && t < e) - 1;
  if (i < 0) return '';
  const end = edges[i + 1]!;
  return ` (shot ${i + 1}: ${edges[i]}s to ${Number.isFinite(end) ? `${Math.round(end * 10) / 10}s` : 'end'})`;
}

/** Changes whenever the prompt, schema, model or effort of the video call changes, so old cached answers aren't reused. */
export const CACHE_VERSION = createHash('sha256').update([MODEL, EFFORT, SYSTEM_PROMPT, jsonInstructions(PlanSchema), process.env.CLAUDE_CHECK ?? '', VIDEO_MODEL ? `${VIDEO_MODEL}:${VIDEO_EFFORT}` : ''].join('\n')).digest('hex').slice(0, 16);

/** The cache version for a prompt with these worked examples: new or changed examples start a fresh cache. */
export const cacheVersion = (examples: FewShot[]) =>
  examples.length ? createHash('sha256').update(CACHE_VERSION + fewShotText(examples)).digest('hex').slice(0, 16) : CACHE_VERSION;

/** A worked example for the video call: a post as text and the workout it should become. */
export interface FewShot {
  input: string;
  label: WorkoutPlan;
}

/**
 * Worked examples appended to the system prompt, so a smaller model copies the naming style
 * ("Kneeling Kettlebell Halo", "Two-Handed Kettlebell Swing") and how rounds are counted. They're in
 * the cached part of the prompt, so they cost almost nothing after the first import.
 */
export function fewShotText(examples: FewShot[]): string {
  if (!examples.length) return '';
  const one = (e: FewShot, i: number) => `<example ${i + 1}>\n<post>\n${e.input.trim()}\n</post>\n(The frames of this post aren't shown here.)\n<workout>\n${JSON.stringify(e.label)}\n</workout>\n</example ${i + 1}>`;
  return `\n\nWorked examples: earlier posts and the workouts an expert made from them. Follow their naming style (specific names with the equipment and position, e.g. "Kneeling", "Two-Handed", "Alternating"), how they split blocks and count rounds, and their level of detail. They are examples only: never copy their moves into another post.\n\n${examples.map(one).join('\n\n')}`;
}

/**
 * The examples the server gives the video call: FEW_SHOT_FILE (default DATA_DIR/few-shot.json, made
 * with `npm run model-test -- --save-few-shot`). Only used when the model isn't Sonnet or bigger
 * (FEW_SHOT=on forces them on, off turns them off). Read once.
 */
let fewShotCache: Promise<FewShot[]> | null = null;
export function loadFewShot(dataDir: string, model = MODEL): Promise<FewShot[]> {
  const mode = process.env.FEW_SHOT || 'auto';
  if (mode === 'off' || (mode === 'auto' && !/haiku/.test(model))) return Promise.resolve([]);
  fewShotCache ??= readFile(process.env.FEW_SHOT_FILE || path.join(dataDir, 'few-shot.json'), 'utf8')
    .then((t) => JSON.parse(t) as FewShot[])
    .catch(() => []);
  return fewShotCache;
}

/**
 * Whether two answers for the same post agree on what matters to the person doing the workout:
 * the same blocks and rounds, the same amounts and sets, and mostly the same moves. Used to check a
 * small model against itself: when two of its answers differ, it wasn't sure.
 */
export function plansAgree(a: WorkoutPlan, b: WorkoutPlan): boolean {
  if (a.isWorkout !== b.isWorkout) return false;
  if (!a.isWorkout) return true;
  if (a.blocks.length !== b.blocks.length) return false;
  // Block by block: the same rounds, the same number of moves and mostly the same moves, so a move
  // can't sit in a 3-round block in one answer and a 1-round block in the other.
  for (const [i, x] of a.blocks.entries()) {
    const y = b.blocks[i]!;
    if (x.rounds !== y.rounds || x.exercises.length !== y.exercises.length) return false;
    if (scorePlan({ ...a, blocks: [x] }, { ...b, blocks: [y] }).names < 0.5) return false;
  }
  const s = scorePlan(a, b);
  return s.sets === 1 && s.amount >= 0.9 && s.mode === 1 && s.names >= 0.5;
}

export interface PlanOptions {
  model?: string;
  effort?: 'low' | 'medium' | 'high';
  /** Asked when the main model can't answer (or, with check, when its two answers differ). */
  escalate?: string | null;
  /** Worked examples for the system prompt. */
  examples?: FewShot[];
  /** Ask the main model twice; if the answers differ, ask the escalation model instead. */
  check?: boolean;
  /**
   * Keep this call on Claude even when VIDEO_MODEL is set: the user's own video (its stills and what's
   * said in it) only ever goes to Claude, as the privacy page and the app's consent say.
   */
  claudeOnly?: boolean;
}

/** CLAUDE_CHECK=on: ask a small main model twice and give disagreements to the escalation model. */
export const CHECK = process.env.CLAUDE_CHECK === 'on';

/** The video call on VIDEO_MODEL through OpenRouter: the same prompt, stills and schema as Claude's. */
async function askVideoModel(content: Anthropic.Beta.BetaContentBlockParam[], calls: Call[]): Promise<WorkoutPlan> {
  const id = await resolveOpenRouter(VIDEO_MODEL!);
  const r = await askOpenRouterJson(id, VIDEO_EFFORT, SYSTEM_PROMPT + jsonInstructions(PlanSchema), content, (text) => parseJson(text, PlanSchema), 1);
  calls.push({ model: id, input: r.input, output: r.output, cost: r.cost });
  return r.value as WorkoutPlan;
}

/** The video call: the main model first, the escalation model when the main one can't (or isn't sure). */
export async function askPlan(client: Client, content: Anthropic.Beta.BetaContentBlockParam[], calls: Call[], opts: PlanOptions = {}): Promise<WorkoutPlan> {
  const model = opts.model ?? MODEL;
  const effort = opts.effort ?? EFFORT;
  const escalate = opts.escalate === undefined ? ESCALATE_MODEL : opts.escalate;
  const ask = (m: string) =>
    askJson(client, { model: m, system: SYSTEM_PROMPT + (m === model ? fewShotText(opts.examples ?? []) : ''), content, schema: PlanSchema, effort: m === model ? effort : ESCALATE_EFFORT, maxTokens: 16000, serverFallback: hasServerFallback(m) }, calls);
  const toEscalate = escalate && escalate !== model ? escalate : null;
  // Another company's model first when VIDEO_MODEL is set (only for the server's own setting, not tests that pick a model).
  if (VIDEO_MODEL && !opts.model && !opts.claudeOnly) {
    try {
      return await askVideoModel(content, calls);
    } catch (e) {
      console.warn(`[convert] ${VIDEO_MODEL} couldn't answer (${(e as Error).message}); asking ${model}`);
    }
  }
  try {
    if (!opts.check || !toEscalate) return await ask(model);
    const [a, b] = await Promise.all([ask(model), ask(model)]);
    if (plansAgree(a, b)) return a;
    console.log(`[convert] ${model}'s two answers differ; asking ${toEscalate}`);
    return await ask(toEscalate);
  } catch (e) {
    if (!toEscalate) throw e;
    console.warn(`[convert] ${model} couldn't answer (${(e as Error).message}); asking ${toEscalate}`);
    return ask(toEscalate);
  }
}

export async function convertToWorkout(
  media: Media,
  dir: string,
  extraText: string | null,
  sourceUrl: string | null,
  apiKey?: string | null,
  dataDir = dir,
  /** The user agreed to share this import, anonymously, to train the in-app model. */
  share = false,
): Promise<ClaudeWorkout> {
  // A public post someone already turned into a workout: the same workout, without asking the AI again.
  // Never for the user's own video or when they added their own notes (those change the answer).
  const key = media.ownVideo || hasOwnNotes(extraText) ? null : postKey(sourceUrl);
  if (!key) return freshWorkout(media, dir, extraText, sourceUrl, apiKey, dataDir, share);
  const input = { frames: media.frames.length, photos: media.photos?.length ?? 0, caption: Boolean(media.caption?.trim()) };
  const version = cacheVersion(await loadFewShot(dataDir));
  const hit = await readCached<ClaudeWorkout>(dataDir, key, version, input);
  if (hit) {
    console.log(`[cost] ${key}: from the shared post cache, no AI call ≈ $0.000`);
    return hit;
  }
  return shareInFlight(key, input, async () => {
    const workout = await freshWorkout(media, dir, extraText, sourceUrl, apiKey, dataDir, share);
    if (workout.isWorkout) await writeCached(dataDir, key, version, input, workout).catch((e) => console.warn(`[post-cache] couldn't save: ${(e as Error).message}`));
    return workout;
  });
}

async function freshWorkout(
  media: Media,
  dir: string,
  extraText: string | null,
  sourceUrl: string | null,
  apiKey: string | null | undefined,
  dataDir: string,
  share: boolean,
): Promise<ClaudeWorkout> {
  const client = claudeClient(apiKey);
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];

  const meta = describePost(media, extraText, sourceUrl);
  content.push({ type: 'text', text: meta || 'No caption available.' });

  for (const frame of media.frames) {
    const data = await stillForClaude(path.join(dir, frame.file));
    content.push({ type: 'text', text: `Frame at ${frame.t}s${shotLabel(frame.t, media)}` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
  }
  // A carousel's pictures: no time in any video, so never a clip.
  for (const [i, photo] of (media.photos ?? []).entries()) {
    const data = (await readFile(path.join(dir, photo.file))).toString('base64');
    content.push({ type: 'text', text: `Photo ${i + 1} of the post (a picture, not part of a video: no clip comes from it)` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
  }
  content.push({ type: 'text', text: 'Turn this into a structured workout.' });

  const calls: Call[] = [];
  const label = sourceUrl ? sourceUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').slice(0, 60) : 'text import';
  try {
    // Clip edges are tidied against the exact scene cuts locally (clips.ts), before anything is saved.
    // Edges tidied as for any video; then a carousel's moves get the videos Claude named for them.
    // Then edges inside one take (no cut to snap to) are checked by the small model and placed with the marks (edges.ts).
    const answer = refineClips(await askPlan(client, content, calls, { examples: await loadFewShot(dataDir), check: CHECK, claudeOnly: Boolean(media.ownVideo) }), media);
    const checkEdges = (edgeContent: Anthropic.Beta.BetaContentBlockParam[]) =>
      askJson(client, { model: COACH_MODEL, system: EDGE_PROMPT, content: edgeContent, schema: EdgeAnswerSchema, effort: 'low', maxTokens: 4000, serverFallback: false }, calls);
    const plan = slideClips(answer.isWorkout ? await refineEdges(answer, media, dir, checkEdges) : answer, media);
    // Only shared imports of public posts: never the user's own video, and never their notes.
    if (share && sourceUrl && !media.ownVideo) {
      const link = cleanSourceUrl(sourceUrl);
      const example = { input: describePost(media, null, link), frames: media.frames.length, label: plan, model: calls[0]?.model ?? MODEL, sourceUrl: link };
      await recordExample(dataDir, example, { dir, frames: media.frames });
    }
    if (!plan.isWorkout) return { ...plan, blocks: [] };
    const howTo = await coach(client, plan, dataDir, calls);
    return WorkoutSchema.parse({
      ...plan,
      blocks: plan.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, ...(howTo.get(exerciseKey(e.name)) ?? EMPTY_COACHING) })) })),
    });
  } finally {
    const cost = logCost(calls, `${label} (${media.frames.length} frames)`);
    // Only the server's own key counts toward its daily cap.
    if (!apiKey) await addSpend(cost).catch((e) => console.warn('[spend] could not save', e));
  }
}
