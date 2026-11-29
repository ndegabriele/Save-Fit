/**
 * Save Fit data model.
 *
 * A Workout is made of Blocks (warm-up, main circuit, cool-down ...).
 * Each Block keeps its own `source`, so a merged workout can mix videos and
 * creators: warm-up from creator A, main set from B, stretch from C.
 */

export type Category = 'strength' | 'hiit' | 'cardio' | 'mobility' | 'core' | 'mixed';
export type Difficulty = 'beginner' | 'intermediate' | 'advanced';
export type BlockKind = 'warmup' | 'main' | 'circuit' | 'finisher' | 'cooldown';
/** time: a timer runs. reps: a count, tap when done. distance: metres ("400 m run", "50 m ski"), tap when done. */
export type ExerciseMode = 'time' | 'reps' | 'distance';
export type Platform = 'instagram' | 'tiktok' | 'youtube' | 'other';

export interface Creator {
  name: string;
  handle?: string | null;
  platform?: Platform;
  /** Profile picture (absolute URL or a server /media path). */
  avatarUrl?: string | null;
}

export interface Source {
  /** Original post link (Instagram / TikTok / YouTube ...). */
  url?: string | null;
  /** Video we can stream for clips (served by the Save Fit server). */
  videoUrl?: string | null;
  thumbnailUrl?: string | null;
  creator?: Creator | null;
  /** Title of the workout the block came from (for merged workouts). */
  workoutTitle?: string | null;
  workoutId?: string | null;
}

export interface Exercise {
  id: string;
  name: string;
  mode: ExerciseMode;
  /** Seconds of work per set when mode === 'time'. */
  durationSec: number;
  /** Reps per set when mode === 'reps'. */
  reps: number;
  /** Metres per set when mode === 'distance'. */
  distanceM?: number;
  sets: number;
  /** Rest after each set, seconds. */
  restSec: number;
  /** Do the exercise on each side (left then right). */
  perSide: boolean;
  /** e.g. "2 × 8 kg dumbbells", "bodyweight". */
  load?: string | null;
  /** e.g. "3-1-1", "slow on the way down". */
  tempo?: string | null;
  /** Numbered how-to steps. */
  steps: string[];
  /** Short form cues shown during the workout. */
  cues: string[];
  commonMistakes: string[];
  muscles: string[];
  equipment: string[];
  easier?: string | null;
  harder?: string | null;
  breathing?: string | null;
  /** Segment of the source video that shows this movement. */
  clip?: { start: number; end: number } | null;
  notes?: string | null;
}

export interface Block {
  id: string;
  title: string;
  kind: BlockKind;
  rounds: number;
  restBetweenRoundsSec: number;
  exercises: Exercise[];
  source?: Source | null;
}

export type WorkoutStatus = 'processing' | 'ready' | 'failed';

export interface Workout {
  id: string;
  title: string;
  summary?: string | null;
  category: Category;
  difficulty: Difficulty;
  creators: Creator[];
  equipment: string[];
  targetMuscles: string[];
  blocks: Block[];
  /** General tips from the creator / AI (safety, progressions ...). */
  tips: string[];
  /** Things the AI had to guess. Shown so the user knows what to check. */
  assumptions: string[];
  source?: Source | null;
  status: WorkoutStatus;
  /** Imported but not looked over yet: opening it shows the review screen first. */
  needsReview?: boolean;
  /** Server import job id while processing. */
  jobId?: string | null;
  jobStage?: string | null;
  error?: string | null;
  mergedFrom?: string[];
  createdAt: number;
  updatedAt: number;
  lastPlayedAt?: number | null;
  timesCompleted: number;
  /** Hearted by the user; shown under the Favourites filter. */
  favorite?: boolean;
}

/** One time a workout was played: kept in History and on the workout's page. */
export interface Session {
  id: string;
  workoutId: string;
  /** Copied in so the log still reads right after the workout is renamed or deleted. */
  title: string;
  category: Category;
  /** When the first exercise started (after the get-ready countdown), ms. */
  startedAt: number;
  endedAt: number;
  /** Time spent working out: excludes the get-ready countdown and pauses. */
  activeSec: number;
  /** Exercises (work steps) done, and how many the workout has. */
  movesDone: number;
  movesTotal: number;
  /** false when ended early. */
  completed: boolean;
}
