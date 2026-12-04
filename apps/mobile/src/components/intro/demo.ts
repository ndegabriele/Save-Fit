import { useAssets } from 'expo-asset';
import { useMemo } from 'react';
import { normalizeDraft, type WorkoutDraft } from '@/lib/normalize';
import { SAMPLE_WORKOUTS } from '@/lib/samples';
import type { Workout } from '@/lib/types';

/**
 * The intro's demo workouts, shown with the app's real components (tiles, cards, the player).
 * The clips are royalty-free stock (Mixkit Free License, mixkit.co), cut to 9:16 and bundled.
 * Coaches are fictional.
 */
const MEDIA = [require('../../../assets/intro/kettlebell.mp4'), require('../../../assets/intro/kettlebell.jpg'), require('../../../assets/intro/yoga.mp4'), require('../../../assets/intro/yoga.jpg')];

let n = 0;
const id = () => `intro-${++n}`;

function make(draft: WorkoutDraft, extra?: Partial<Workout>): Workout {
  return { ...normalizeDraft(draft, { id: id(), createdAt: 0, timesCompleted: 0 }, id, 0), ...extra };
}

export interface Demo {
  kettlebellVideo: string;
  yogaVideo: string;
  /** The post being saved (strength, kettlebell clip). */
  kettlebell: Workout;
  /** The same post while it's being read. */
  saving: Workout;
  yoga: Workout;
  warmup: Workout;
  /** The three parts merged into one session. */
  merged: Workout;
}

export function useDemo(): Demo | null {
  const [assets] = useAssets(MEDIA);
  return useMemo(() => {
    if (!assets) return null;
    const [kbVideo, kbPoster, yogaVideo, yogaPoster] = assets.map((a) => a.localUri ?? a.uri);
    const kettlebell = make({
      title: 'Kettlebell Power Circuit',
      category: 'strength',
      difficulty: 'intermediate',
      creators: [{ name: 'Leo Marsh', handle: '@leo.lifts', platform: 'instagram' }],
      blocks: [
        {
          kind: 'circuit',
          rounds: 3,
          restBetweenRoundsSec: 60,
          exercises: [
            { name: 'Clean and Press', mode: 'reps', reps: 10, restSec: 20, equipment: ['Kettlebell'], clip: { start: 0.6, end: 2.4 } },
            { name: 'Goblet Squat', mode: 'reps', reps: 12, restSec: 20, equipment: ['Kettlebell'], clip: { start: 2.4, end: 3.8 } },
            { name: 'Overhead Hold', mode: 'time', durationSec: 30, restSec: 20, equipment: ['Kettlebell'], clip: { start: 3.8, end: 5.8 } },
          ],
        },
      ],
      source: { url: 'https://www.instagram.com/reel/…', videoUrl: kbVideo, thumbnailUrl: kbPoster },
    });
    const yoga = make({
      title: 'Sunset Yoga Stretch',
      category: 'mobility',
      difficulty: 'beginner',
      creators: [{ name: 'Ana Ruiz', handle: '@ana.flows', platform: 'tiktok' }],
      blocks: [
        {
          kind: 'cooldown',
          rounds: 1,
          restBetweenRoundsSec: 0,
          exercises: [{ name: 'Triangle Pose', mode: 'time', durationSec: 30, perSide: true, restSec: 10, equipment: ['Mat'], clip: { start: 0, end: 5.8 } }],
        },
      ],
      source: { url: 'https://www.tiktok.com/@ana.flows/video/…', videoUrl: yogaVideo, thumbnailUrl: yogaPoster },
    });
    const warmup = make(SAMPLE_WORKOUTS[0]!);
    const merged: Workout = {
      ...make({ title: 'My Saturday Session', category: 'mixed', difficulty: 'intermediate', blocks: [] }),
      creators: [...warmup.creators, ...kettlebell.creators, ...yoga.creators],
      blocks: [...warmup.blocks, ...kettlebell.blocks.map((b) => ({ ...b, source: kettlebell.source })), ...yoga.blocks.map((b) => ({ ...b, source: yoga.source }))],
      source: null,
      mergedFrom: [warmup.id, kettlebell.id, yoga.id],
    };
    const saving: Workout = { ...kettlebell, status: 'processing', jobStage: 'reading' };
    return { kettlebellVideo: kbVideo!, yogaVideo: yogaVideo!, kettlebell, saving, yoga, warmup, merged };
  }, [assets]);
}
