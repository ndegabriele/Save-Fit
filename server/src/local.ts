import { z } from 'zod';
import { coach, describePost } from './convert.ts';
import { exerciseKey } from './library.ts';
import type { Media } from './media.ts';
import { WorkoutSchema, type ClaudeWorkout, type ExerciseCoaching, type WorkoutPlan } from './schema.ts';

/**
 * The small-model engine: the same job Claude does, done by a tiny open model (Gemma 3 270M,
 * SmolLM2 360M, Qwen3 0.6B...) running in llama.cpp. It reads the post as text only and fills a
 * compact schema; everything else gets sensible defaults. This is the test bench for the model
 * that will later run inside the app (llama.cpp via llama.rn), so it stays deliberately simple.
 *
 * Talks to llama-server's OpenAI-compatible endpoint (LOCAL_LLM_URL). JSON output is forced with
 * a JSON schema, which llama.cpp turns into a grammar, so a small model can't write broken JSON.
 */
export const LOCAL_URL = (process.env.LOCAL_LLM_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');

const KINDS = ['warmup', 'main', 'circuit', 'finisher', 'cooldown'] as const;
const CATEGORIES = ['strength', 'hiit', 'cardio', 'mobility', 'core', 'mixed'] as const;
const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;

/** Small on purpose: every field costs a tiny model accuracy and time. */
export const MiniPlanSchema = z.object({
  isWorkout: z.boolean(),
  title: z.string(),
  category: z.enum(CATEGORIES),
  difficulty: z.enum(LEVELS),
  blocks: z.array(
    z.object({
      kind: z.enum(KINDS),
      rounds: z.number().int(),
      restBetweenRoundsSec: z.number().int(),
      exercises: z.array(
        z.object({
          name: z.string(),
          mode: z.enum(['time', 'reps', 'distance']),
          seconds: z.number().int().nullable(),
          reps: z.number().int().nullable(),
          metres: z.number().int().nullable(),
          sets: z.number().int(),
          restSec: z.number().int(),
          perSide: z.boolean(),
        }),
      ),
    }),
  ),
});
export type MiniPlan = z.infer<typeof MiniPlanSchema>;

/** Hand-written so llama.cpp's grammar converter gets a plain schema (no anyOf), with lengths capped. */
export const MINI_JSON_SCHEMA = {
  type: 'object',
  properties: {
    isWorkout: { type: 'boolean' },
    title: { type: 'string', maxLength: 48 },
    category: { type: 'string', enum: CATEGORIES },
    difficulty: { type: 'string', enum: LEVELS },
    blocks: {
      type: 'array',
      maxItems: 6,
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: KINDS },
          rounds: { type: 'integer', minimum: 1, maximum: 20 },
          restBetweenRoundsSec: { type: 'integer', minimum: 0, maximum: 600 },
          exercises: {
            type: 'array',
            maxItems: 15,
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', maxLength: 60 },
                mode: { type: 'string', enum: ['time', 'reps', 'distance'] },
                seconds: { type: ['integer', 'null'], minimum: 1, maximum: 3600 },
                reps: { type: ['integer', 'null'], minimum: 1, maximum: 500 },
                metres: { type: ['integer', 'null'], minimum: 1, maximum: 100000 },
                sets: { type: 'integer', minimum: 1, maximum: 20 },
                restSec: { type: 'integer', minimum: 0, maximum: 600 },
                perSide: { type: 'boolean' },
              },
              required: ['name', 'mode', 'seconds', 'reps', 'metres', 'sets', 'restSec', 'perSide'],
              additionalProperties: false,
            },
          },
        },
        required: ['kind', 'rounds', 'restBetweenRoundsSec', 'exercises'],
        additionalProperties: false,
      },
    },
  },
  required: ['isWorkout', 'title', 'category', 'difficulty', 'blocks'],
  additionalProperties: false,
} as const;

/** Short and literal: small models follow a few plain rules better than a long brief. */
export const LOCAL_PROMPT = `You turn a workout post from social media into JSON.
Rules:
- One block per part of the workout, in order. kind is warmup, main, circuit, finisher or cooldown.
- A circuit done N times is one block with rounds = N and sets = 1 on each exercise.
- "3x10" or "3 sets of 10" means sets = 3, reps = 10, mode = reps.
- Anything in seconds or minutes is mode = time with seconds set and reps null.
- A rep target is mode = reps with reps set and seconds null.
- A distance ("400m run", "50m ski", "1km row") is mode = distance with metres set. Never reps.
- perSide is true only for "each side", "each leg", "per arm" and similar. Alternating or side-to-side moves are perSide false.
- Never write left or right in a name. Left then right of the same move is one exercise with perSide true.
- On-screen text often names each exercise with its reps or time. The times show the order. Fix obvious typos.
- Use the numbers in the post. If none are given use 40 seconds work and 20 seconds rest.
- Exercise names in Title Case with equipment, e.g. "Dumbbell Romanian Deadlift".
- If the post is not a workout, set isWorkout to false and blocks to [].`;

export interface LocalResult {
  plan: MiniPlan;
  ms: number;
  promptTokens: number | null;
  outputTokens: number | null;
  model: string | null;
}

/** One call to the local model. Retries once if the answer doesn't validate. */
export async function askLocal(
  input: string,
  opts: {
    url?: string;
    model?: string;
    timeoutMs?: number;
    /** JPEG frames for a vision model, with their times. */ images?: { data: Buffer; t: number }[];
  } = {},
): Promise<LocalResult> {
  const url = (opts.url ?? LOCAL_URL).replace(/\/+$/, '');
  let lastError = '';
  // Timed from the first attempt, so a retry counts towards the model's real speed.
  const started = Date.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 180_000),
      body: JSON.stringify({
        model: opts.model ?? process.env.LOCAL_LLM_MODEL ?? 'local',
        messages: opts.images?.length ? visionChatFor(input, opts.images) : chatFor(input),
        temperature: 0,
        max_tokens: 2048,
        response_format: { type: 'json_schema', json_schema: { name: 'workout', strict: true, schema: MINI_JSON_SCHEMA } },
        // Qwen3 thinks out loud by default; ignored by models without that switch.
        chat_template_kwargs: { enable_thinking: false },
      }),
    }).catch((e: Error) => {
      throw new Error(`The local model isn't reachable at ${url} (${e.message}). Start llama-server first (see docs/LOCAL-MODEL.md).`);
    });
    if (!res.ok) throw new Error(`The local model answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = (await res.json()) as {
      model?: string;
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = (body.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const parsed = parseMini(text);
    if (parsed.ok) {
      return {
        plan: parsed.plan,
        ms: Date.now() - started,
        promptTokens: body.usage?.prompt_tokens ?? null,
        outputTokens: body.usage?.completion_tokens ?? null,
        model: body.model ?? null,
      };
    }
    lastError = `${parsed.error}; it wrote: ${text.slice(0, 160).replace(/\s+/g, ' ')}`;
  }
  throw new Error(`The local model returned an unreadable answer (${lastError.slice(0, 400)}).`);
}

export function parseMini(text: string): { ok: true; plan: MiniPlan } | { ok: false; error: string } {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, error: 'no JSON object' };
  try {
    const r = MiniPlanSchema.safeParse(JSON.parse(text.slice(start, end + 1)));
    return r.success ? { ok: true, plan: r.data } : { ok: false, error: z.prettifyError(r.error) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const BLOCK_TITLES: Record<(typeof KINDS)[number], string> = {
  warmup: 'Warm-up',
  main: 'Main set',
  circuit: 'Circuit',
  finisher: 'Finisher',
  cooldown: 'Cool-down',
};

/** Fills the full plan from the compact one, with defaults for what the small model doesn't write. */
export function expandPlan(mini: MiniPlan, media: Pick<Media, 'uploader' | 'handle'>): WorkoutPlan {
  const blocks = mini.blocks
    .filter((b) => b.exercises.length)
    .map((b) => ({
      title: BLOCK_TITLES[b.kind],
      kind: b.kind,
      rounds: Math.max(1, b.rounds),
      restBetweenRoundsSec: Math.max(0, b.restBetweenRoundsSec),
      exercises: b.exercises.map((e) => {
        return {
          name: e.name.trim(),
          mode: e.mode,
          durationSec: e.mode === 'time' ? (e.seconds ?? 40) : null,
          reps: e.mode === 'reps' ? (e.reps ?? 10) : null,
          distanceM: e.mode === 'distance' ? (e.metres ?? 400) : null,
          sets: Math.max(1, e.sets),
          restSec: Math.max(0, e.restSec),
          perSide: e.perSide,
          load: null,
          tempo: null,
          equipment: [],
          clipStartSec: null,
          clipEndSec: null,
          notes: null,
        };
      }),
    }));
  const count = blocks.reduce((n, b) => n + b.exercises.length, 0);
  return {
    isWorkout: mini.isWorkout && count > 0,
    notWorkoutReason: mini.isWorkout ? null : "This post doesn't look like a workout.",
    title: mini.title.trim().slice(0, 40) || 'Saved workout',
    summary: `${count} exercise${count === 1 ? '' : 's'} in ${blocks.length} block${blocks.length === 1 ? '' : 's'}. Read from the post by the test model.`,
    category: mini.category,
    difficulty: mini.difficulty,
    creatorName: media.uploader,
    creatorHandle: media.handle ? `@${media.handle.replace(/^@/, '')}` : null,
    equipment: [],
    targetMuscles: [],
    blocks,
    tips: [],
    assumptions: ['Made by the small test model from the caption and subtitles only. Check reps and timings.'],
  };
}

const EMPTY_COACHING: ExerciseCoaching = { steps: [], cues: [], commonMistakes: [], muscles: [], easier: null, harder: null, breathing: null };

/** The local engine's version of convertToWorkout: no Claude, no API key, no cost. */
export async function convertLocally(media: Media, extraText: string | null, sourceUrl: string | null, dataDir: string): Promise<ClaudeWorkout> {
  const input = describePost(media, extraText, sourceUrl) || 'No caption available.';
  const r = await askLocal(input);
  console.log(`[local] ${r.model ?? 'model'}: ${r.promptTokens ?? '?'} in + ${r.outputTokens ?? '?'} out tokens, ${(r.ms / 1000).toFixed(1)}s, $0`);
  const plan = expandPlan(r.plan, media);
  if (!plan.isWorkout) return { ...plan, blocks: [] };
  // How-tos only from the exercise library (written earlier by Claude imports); no new ones.
  const howTo = await coach(null, plan, dataDir, []);
  return WorkoutSchema.parse({
    ...plan,
    blocks: plan.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, ...(howTo.get(exerciseKey(e.name)) ?? EMPTY_COACHING) })) })),
  });
}

/** The reverse of expandPlan: what the small model should have answered for a full plan (training labels). */
export function toMini(plan: WorkoutPlan): MiniPlan {
  return {
    isWorkout: plan.isWorkout,
    title: plan.title,
    category: plan.category,
    difficulty: plan.difficulty,
    blocks: plan.blocks.map((b) => ({
      kind: b.kind,
      rounds: b.rounds,
      restBetweenRoundsSec: b.restBetweenRoundsSec,
      exercises: b.exercises.map((e) => ({
        name: e.name,
        mode: e.mode,
        seconds: e.mode === 'time' ? Math.round(e.durationSec ?? 40) : null,
        reps: e.mode === 'reps' ? Math.round(e.reps ?? 10) : null,
        metres: e.mode === 'distance' ? Math.round(e.distanceM ?? 400) : null,
        sets: e.sets,
        restSec: e.restSec,
        perSide: e.perSide,
      })),
    })),
  };
}

/** The exact chat a small model sees, so training and use match. */
export function chatFor(input: string): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: LOCAL_PROMPT },
    { role: 'user', content: `${input}\n\nWrite the workout as JSON.` },
  ];
}

/** The user text a vision model gets after its frames: when each frame was taken, then the post. */
function visionText(input: string, times: number[]) {
  return `The images are frames from the video, at ${times.map((t) => `${t}s`).join(', ')}.\n\n${input}\n\nWrite the workout as JSON.`;
}

/**
 * The same chat with frames for a vision model (OpenAI image parts, which llama-server and
 * mlx_vlm.server read). Frames come first, then the text, which is where mlx_vlm.train puts the
 * images when it trains, so training and use match.
 */
export function visionChatFor(input: string, images: { data: Buffer; t: number }[]) {
  return [
    { role: 'system' as const, content: LOCAL_PROMPT },
    {
      role: 'user' as const,
      content: [
        ...images.map((im) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${im.data.toString('base64')}` } })),
        {
          type: 'text',
          text: visionText(
            input,
            images.map((im) => im.t),
          ),
        },
      ],
    },
  ];
}

/** The training form of visionChatFor: plain text, with the image files listed beside it in the row. */
export function visionTrainingChat(input: string, frames: { t: number }[]): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: LOCAL_PROMPT },
    {
      role: 'user',
      content: visionText(
        input,
        frames.map((f) => f.t),
      ),
    },
  ];
}
