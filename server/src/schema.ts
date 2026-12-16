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
  equipment: z
    .array(z.string())
    .default([])
    .describe('Plain equipment names only, e.g. "Kettlebell", "Dumbbells", "Bench". No grips, weights or how to hold it.'),
  clipVideo: z
    .number()
    .nullish()
    .describe('Carousels with several videos only: which of the post\'s videos (1, 2, 3…) shows this exercise. null otherwise.'),
  clipStartSec: z.number().nullish().describe('Start of the part of the video that shows only this exercise: a scene cut when the move starts a shot, else the first frame that clearly shows it.'),
  clipEndSec: z.number().nullish().describe('End of that part: the scene cut where its last shot ends, else the last frame that clearly shows it. Never past the start of another move.'),
});

/**
 * How to do an exercise. Generic for the movement, so it comes from the exercise library
 * (library.ts) or a small text-only call, never from the video call.
 */
export const ExerciseCoachingSchema = z.object({
  steps: z.array(z.string()).default([]).describe('Exactly 3 imperative how-to steps, in order: set up, the movement, finish. Max 10 words each.'),
  cues: z.array(z.string()).default([]).describe('Exactly 2 form cues, max 3 words each, e.g. "Chest up", "Squeeze glutes".'),
  commonMistakes: z.array(z.string()).default([]).describe('Exactly 1 frequent mistake to avoid, max 5 words, e.g. "Rounding the lower back".'),
});

export const ExerciseSchema = ExercisePlanSchema.extend(ExerciseCoachingSchema.shape);

/** What the cheap coaching call returns: one entry per exercise name it was given. */
export const CoachingBatchSchema = z.object({
  exercises: z.array(ExerciseCoachingSchema.extend({ name: z.string().describe('The exercise name exactly as given.') })),
});

const block = <E extends z.ZodType>(exercise: E) => z.object({
  title: z.string().describe('The standard name for the kind ("Warm-up", "Main set", "Circuit", "Finisher", "Cool-down"). Not the creator\'s nickname for it.'),
  kind: z.enum(['warmup', 'main', 'circuit', 'finisher', 'cooldown']),
  rounds: z.number().describe('How many times the block is repeated. For an AMRAP, a realistic estimate for the time cap.'),
  restBetweenRoundsSec: z.number(),
  format: z.enum(['amrap', 'emom', 'for_time', 'tabata']).nullish().describe('Only when the post names a timed format: amrap (as many rounds as possible in a time, or repeat until a timer ends), emom (a new round every minute or every N minutes), for_time (as fast as possible, maybe with a cap), tabata (20 s on / 10 s off). Null for plain rounds and sets.'),
  timeCapSec: z.number().nullish().describe('The stated total time of an amrap or emom, or the cap of a for_time, in seconds. Null when not stated or no format.'),
  everySec: z.number().nullish().describe('emom only: seconds between round starts (60 every minute, 180 every 3 minutes). Null otherwise.'),
  exercises: z.array(exercise),
});
export const BlockSchema = block(ExerciseSchema);

const workout = <E extends z.ZodType>(exercise: E) => z.object({
  isWorkout: z.boolean().describe('False if the post does not contain a workout or exercise routine.'),
  notWorkoutReason: z.string().nullish(),
  title: z.string().describe('Catchy but descriptive, max 40 characters, e.g. "Upper Body Dumbbell Circuit".'),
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
