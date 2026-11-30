import { z } from 'zod';

/**
 * What Claude returns. It mirrors the app's Workout model (apps/mobile/src/lib/types.ts)
 * minus ids and app state. The app normalizes and clamps everything on arrival.
 */
export const ExercisePlanSchema = z.object({
  name: z.string().describe('Common exercise name in Title Case, e.g. "Dumbbell Romanian Deadlift".'),
  mode: z.enum(['time', 'reps', 'distance']).describe('"time" for intervals/holds, "reps" when a rep count is the target, "distance" when the target is metres or km ("400m run", "50m ski").'),
  durationSec: z.number().nullish().describe('Work seconds per set (mode=time). null for reps.'),
  reps: z.number().nullish().describe('Reps per set (mode=reps), per side if perSide. null for time and distance.'),
  distanceM: z.number().nullish().describe('Metres per set (mode=distance), e.g. 400 for "400m run", 1000 for "1km row". null otherwise.'),
  sets: z.number().describe('Sets of this exercise within one round. Usually 1 in circuits.'),
  restSec: z.number().describe('Rest after each set in seconds. 0 if moving straight on.'),
  perSide: z.boolean().describe('True only when all reps/time are done on one side, then repeated on the other ("10 each leg"). False for alternating or side-to-side moves.'),
  load: z.string().nullish().describe('Always set, max 6 words. Weight, resistance or how to hold it, e.g. "2 × 10 kg dumbbells", "1 kettlebell held by the horns" or "Bodyweight".'),
  tempo: z.string().nullish().describe('Always set, max 4 words: a count like "2-1-1" (down-pause-up), or "Controlled" / "Explosive" / "Steady pace".'),
  equipment: z
    .array(z.string())
    .default([])
    .describe('Plain equipment names only, e.g. "Kettlebell", "Dumbbells", "Bench". No grips, weights or how to hold it: that goes in load or steps.'),
  clipStartSec: z.number().nullish().describe('Start of the part of the video that shows only this exercise: a scene cut when the move starts a shot, else the first frame that clearly shows it.'),
  clipEndSec: z.number().nullish().describe('End of that part: the scene cut where its last shot ends, else the last frame that clearly shows it. Never past the start of another move.'),
  notes: z.string().nullish().describe('Null unless the creator says something specific to this exercise that fits nowhere else.'),
});

/**
 * How to do an exercise. Generic for the movement, so it comes from the exercise library
 * (library.ts) or a small text-only call, never from the video call.
 */
export const ExerciseCoachingSchema = z.object({
  steps: z.array(z.string()).default([]).describe('Exactly 3 imperative how-to steps, in order: 1 set up, 2 the movement, 3 finish or repeat. One sentence each, max 16 words.'),
  cues: z.array(z.string()).default([]).describe('Exactly 2 form cues, max 4 words each, e.g. "Chest up", "Squeeze at the top".'),
  commonMistakes: z.array(z.string()).default([]).describe('Exactly 2 frequent mistakes to avoid, max 8 words each, e.g. "Rounding the lower back".'),
  muscles: z.array(z.string()).default([]).describe('2 to 4 main muscles worked, plain English names, main one first, e.g. "Glutes", "Hamstrings".'),
  easier: z.string().nullish().describe('Always set, max 8 words: one easier version, e.g. "Knee push-ups".'),
  harder: z.string().nullish().describe('Always set, max 8 words: one harder version, e.g. "Deficit push-ups".'),
  breathing: z.string().nullish().describe('Always set, max 8 words, e.g. "Exhale as you press".'),
});

export const ExerciseSchema = ExercisePlanSchema.extend(ExerciseCoachingSchema.shape);

/** What the cheap coaching call returns: one entry per exercise name it was given. */
export const CoachingBatchSchema = z.object({
  exercises: z.array(ExerciseCoachingSchema.extend({ name: z.string().describe('The exercise name exactly as given.') })),
});

const block = <E extends z.ZodType>(exercise: E) => z.object({
  title: z.string().describe('The standard name for the kind ("Warm-up", "Main set", "Circuit", "Finisher", "Cool-down"). Not the creator\'s nickname for it.'),
  kind: z.enum(['warmup', 'main', 'circuit', 'finisher', 'cooldown']),
  rounds: z.number().describe('How many times the block is repeated.'),
  restBetweenRoundsSec: z.number(),
  exercises: z.array(exercise),
});
export const BlockSchema = block(ExerciseSchema);

const workout = <E extends z.ZodType>(exercise: E) => z.object({
  isWorkout: z.boolean().describe('False if the post does not contain a workout or exercise routine.'),
  notWorkoutReason: z.string().nullish(),
  title: z.string().describe('Catchy but descriptive, max 40 characters, e.g. "Upper Body Dumbbell Circuit".'),
  summary: z.string().describe('Exactly two short sentences: what it is and what it trains, then who it suits. Max 200 characters.'),
  category: z.enum(['strength', 'hiit', 'cardio', 'mobility', 'core', 'mixed']),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  creatorName: z.string().nullish().describe('Coach or influencer display name.'),
  creatorHandle: z.string().nullish().describe('@handle if known.'),
  equipment: z.array(z.string()).default([]).describe('Every piece of equipment any exercise uses, plain names, e.g. "Kettlebell", "Mat". Empty for bodyweight only.'),
  targetMuscles: z.array(z.string()).default([]).describe('The 4 main muscle groups trained, plain English ("Forearms", "Biceps"), most worked first.'),
  blocks: z.array(block(exercise)),
  tips: z.array(z.string()).default([]).describe('Exactly 3 coaching tips: the creator\'s own first, then safety or progression advice. One sentence each.'),
  assumptions: z.array(z.string()).default([]).describe('Everything you had to guess (timings, reps, rounds). Plain, short sentences the user can check.'),
});


/** The final workout, as the app receives it. */
export const WorkoutSchema = workout(ExerciseSchema);
/** What the video call returns: the workout without each exercise's how-to. */
export const PlanSchema = workout(ExercisePlanSchema);

export type ClaudeWorkout = z.infer<typeof WorkoutSchema>;
export type WorkoutPlan = z.infer<typeof PlanSchema>;
export type ExerciseCoaching = z.infer<typeof ExerciseCoachingSchema>;
