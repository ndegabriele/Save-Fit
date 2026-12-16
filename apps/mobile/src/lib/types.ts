/**
 * wodstash data model.
 *
 * A Workout is made of Blocks (warm-up, main circuit, cool-down ...).
 * Each Block keeps its own `source`, so a merged workout can mix videos and
 * creators: warm-up from creator A, main set from B, stretch from C.
 */

export type Category = 'strength' | 'hiit' | 'cardio' | 'mobility' | 'core' | 'mixed';
export type Difficulty = 'beginner' | 'intermediate' | 'advanced';
export type BlockKind = 'warmup' | 'main' | 'circuit' | 'finisher' | 'cooldown';
/**
 * How a part is done against the clock, when the coach says so. `rounds` stays the number the player
 * walks through: for an AMRAP it's an estimate of what fits in the time cap.
 * - amrap: as many rounds as possible in timeCapSec (also "repeat until the timer ends").
 * - emom: one round every everySec (60 = every minute, 180 = every 3 minutes), timeCapSec in total.
 * - for_time: done as fast as possible, timeCapSec the cap if given.
 * - tabata: 20 s work / 10 s rest intervals.
 */
export type BlockFormat = 'amrap' | 'emom' | 'for_time' | 'tabata';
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
  /** Video we can stream for clips (served by the wodstash server). Never stored for a streamed post. */
  videoUrl?: string | null;
  /**
   * The post plays from the original, never a copy of ours: the phone finds its video each time
   * (see lib/stream-video), and clips are times in that original.
   */
  streamed?: boolean;
  /**
   * A streamed carousel's or photo post's pictures and videos, in order. Their pictures stay on the
   * platform: an import reads them once, and the workout keeps only its cover.
   */
  items?: SourceItem[] | null;
  /** The addresses found on this phone for a carousel's videos, by item (null for photos). For showing only: never saved. */
  itemVideos?: (string | null)[] | null;
  thumbnailUrl?: string | null;
  creator?: Creator | null;
  /** Title of the workout the block came from (for merged workouts). */
  workoutTitle?: string | null;
  workoutId?: string | null;
}

/** One picture or video of a streamed post (a video's length in seconds). */
export interface SourceItem {
  kind: 'photo' | 'video';
  d?: number | null;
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
  /** Numbered how-to steps (three short ones). */
  steps: string[];
  /** Short form cues: "Focus on" in the how-to card. */
  cues: string[];
  /** "Avoid" in the how-to card. */
  commonMistakes: string[];
  equipment: string[];
  /**
   * Segment of the source video that shows this movement. `item`: for a streamed carousel, which of
   * its items (Source.items) the clip is in, its times in that video.
   */
  clip?: { start: number; end: number; item?: number | null } | null;
  /**
   * A still of this move from a streamed post's video, kept on this phone (`local:stills/…`) with the
   * workout, as its cover is. Its card shows it straight away: TikTok's and YouTube's own players play
   * one clip at a time, and only once they've loaded (see lib/move-stills).
   */
  still?: string | null;
}

export interface Block {
  id: string;
  title: string;
  kind: BlockKind;
  rounds: number;
  restBetweenRoundsSec: number;
  /** Set only when the post names a timed format (AMRAP, EMOM, For time, Tabata). */
  format?: BlockFormat | null;
  /** The format's total time (AMRAP or EMOM length, For time cap). */
  timeCapSec?: number | null;
  /** EMOM only: a new round starts every this many seconds. */
  everySec?: number | null;
  exercises: Exercise[];
  source?: Source | null;
}

export type WorkoutStatus = 'processing' | 'ready' | 'failed';

export interface Workout {
  id: string;
  title: string;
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
  /** Text the user shared with the link, kept so a failed import can be tried again. */
  sharedText?: string | null;
  /** The user's own video (recorded or picked): the first import job that holds it, so a retry needn't upload it again. */
  uploadJobId?: string | null;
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
