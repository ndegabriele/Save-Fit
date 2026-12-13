import { useAssets } from 'expo-asset';
import { useMemo } from 'react';
import { normalizeDraft, type WorkoutDraft } from '@/lib/normalize';
import { SAMPLE_WORKOUTS } from '@/lib/samples';
import type { Workout } from '@/lib/types';

/**
 * The intro's demo workouts, shown with the app's real components (tiles, cards, the player).
 * The clips are placeholder stock footage Nick supplied (Vecteezy), cut to 9:16 and bundled.
 * Coaches are fictional.
 */
const MEDIA = [
  require('../../../assets/intro/dumbbell.mp4'),
  require('../../../assets/intro/dumbbell.jpg'),
  require('../../../assets/intro/stretch.mp4'),
  require('../../../assets/intro/stretch.jpg'),
  // A still of each move's clip, so the carousels show them straight away.
  require('../../../assets/intro/dumbbell-1.jpg'),
  require('../../../assets/intro/dumbbell-2.jpg'),
  require('../../../assets/intro/dumbbell-3.jpg'),
  require('../../../assets/intro/stretch-1.jpg'),
];

/**
 * Placeholder art (Nick, 2026-12-12: official videos and logos come later). Swap the files here and
 * the intro picks them up: the social apps' icons on the first slide, and wodstash's own icon in
 * the share sheet.
 */
export type Platform = 'instagram' | 'tiktok' | 'facebook' | 'youtube';
export const PLATFORMS: Platform[] = ['instagram', 'tiktok', 'facebook', 'youtube'];
export const PLATFORM_ICONS: Record<Platform, number> = {
  instagram: require('../../../assets/intro/apps/instagram.png'),
  tiktok: require('../../../assets/intro/apps/tiktok.png'),
  facebook: require('../../../assets/intro/apps/facebook.png'),
  youtube: require('../../../assets/intro/apps/youtube.png'),
};
export const APP_ICON: number = require('../../../assets/icon.png');

let n = 0;
const id = () => `intro-${++n}`;

function make(draft: WorkoutDraft, extra?: Partial<Workout>): Workout {
  return { ...normalizeDraft(draft, { id: id(), createdAt: 0, timesCompleted: 0 }, id, 0), ...extra };
}

export interface Demo {
  dumbbellVideo: string;
  stretchVideo: string;
  /** The post being saved (strength, dumbbell clip). */
  dumbbell: Workout;
  stretch: Workout;
  warmup: Workout;
  /** The three parts merged into one session. */
  merged: Workout;
  /** Stills for the carousels, by block id. */
  stills: Record<string, (string | null)[]>;
}

export function useDemo(): Demo | null {
  const [assets] = useAssets(MEDIA);
  return useMemo(() => {
    if (!assets) return null;
    const [dbVideo, dbPoster, stVideo, stPoster, db1, db2, db3, st1] = assets.map((a) => a.localUri ?? a.uri);
    const dumbbell = make({
      title: 'Dumbbell Arm Circuit',
      category: 'strength',
      difficulty: 'intermediate',
      creators: [{ name: 'Leo Marsh', handle: '@leo.lifts', platform: 'instagram' }],
      equipment: ['Dumbbells'],
      targetMuscles: ['Biceps', 'Forearms', 'Shoulders'],
      blocks: [
        {
          kind: 'circuit',
          rounds: 3,
          restBetweenRoundsSec: 60,
          exercises: [
            { name: 'Bicep Curl', mode: 'reps', reps: 12, restSec: 20, equipment: ['Dumbbells'], clip: { start: 0.2, end: 2.6 } },
            { name: 'Hammer Curl', mode: 'reps', reps: 10, restSec: 20, equipment: ['Dumbbells'], clip: { start: 2.6, end: 5.2 } },
            { name: 'Curl Hold', mode: 'time', durationSec: 30, restSec: 20, equipment: ['Dumbbells'], clip: { start: 5.2, end: 7.8 } },
          ],
        },
      ],
      source: { url: 'https://www.instagram.com/reel/…', videoUrl: dbVideo, thumbnailUrl: dbPoster },
    });
    const stretch = make({
      title: 'Park Stretch',
      category: 'mobility',
      difficulty: 'beginner',
      creators: [{ name: 'Ana Ruiz', handle: '@ana.flows', platform: 'tiktok' }],
      blocks: [
        {
          kind: 'cooldown',
          rounds: 1,
          restBetweenRoundsSec: 0,
          exercises: [{ name: 'Cross-body Shoulder Stretch', mode: 'time', durationSec: 30, perSide: true, restSec: 10, equipment: [], clip: { start: 0, end: 4.8 } }],
        },
      ],
      source: { url: 'https://www.tiktok.com/@ana.flows/video/…', videoUrl: stVideo, thumbnailUrl: stPoster },
    });
    const warmup = make(SAMPLE_WORKOUTS[0]!);
    const merged: Workout = {
      ...make({ title: 'My Saturday Session', category: 'mixed', difficulty: 'intermediate', blocks: [] }),
      creators: [...warmup.creators, ...dumbbell.creators, ...stretch.creators],
      blocks: [
        ...warmup.blocks.map((b) => ({ ...b, source: warmup.source ? { ...warmup.source, creator: warmup.creators[0], workoutTitle: warmup.title } : b.source })),
        ...dumbbell.blocks.map((b) => ({ ...b, source: { ...dumbbell.source!, creator: dumbbell.creators[0], workoutTitle: dumbbell.title } })),
        ...stretch.blocks.map((b) => ({ ...b, source: { ...stretch.source!, creator: stretch.creators[0], workoutTitle: stretch.title } })),
      ],
      equipment: [...new Set([...warmup.equipment, ...dumbbell.equipment, ...stretch.equipment])],
      source: null,
      mergedFrom: [warmup.id, dumbbell.id, stretch.id],
    };
    const stills: Record<string, (string | null)[]> = {
      [dumbbell.blocks[0]!.id]: [db1 ?? null, db2 ?? null, db3 ?? null],
      [stretch.blocks[0]!.id]: [st1 ?? null],
    };
    return { dumbbellVideo: dbVideo!, stretchVideo: stVideo!, dumbbell, stretch, warmup, merged, stills };
  }, [assets]);
}
