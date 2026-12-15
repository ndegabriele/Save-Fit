import { useEffect, useRef } from 'react';
import { sendCorrection } from './api';
import { useStore } from './store';
import type { Workout } from './types';

/**
 * What a fix teaches the model: the moves and numbers of a workout imported from a public post. Not the
 * title or notes (the user's own words), and nothing for the user's own videos or merged workouts.
 */
export function correctionOf(w: Workout): Record<string, unknown> | null {
  const url = w.source?.url;
  if (!url || w.uploadJobId || w.mergedFrom?.length || w.status !== 'ready') return null;
  if (w.blocks.some((b) => b.source?.url && b.source.url !== url)) return null;
  return {
    url,
    category: w.category,
    difficulty: w.difficulty,
    equipment: w.equipment,
    blocks: w.blocks.map((b) => ({
      title: b.title,
      kind: b.kind,
      rounds: b.rounds,
      restBetweenRoundsSec: b.restBetweenRoundsSec,
      format: b.format ?? null,
      timeCapSec: b.timeCapSec ?? null,
      everySec: b.everySec ?? null,
      exercises: b.exercises.map((e) => ({
        name: e.name,
        mode: e.mode,
        durationSec: e.mode === 'time' ? e.durationSec : null,
        reps: e.mode === 'reps' ? e.reps : null,
        distanceM: e.mode === 'distance' ? (e.distanceM ?? null) : null,
        sets: e.sets,
        restSec: e.restSec,
        perSide: e.perSide,
        equipment: e.equipment,
        clipStartSec: e.clip?.start ?? null,
        clipEndSec: e.clip?.end ?? null,
      })),
    })),
  };
}

/**
 * On a screen that edits a workout (review, edit): when the user leaves having changed its moves or
 * numbers, and has "Help improve imports" on, the fixed version is sent anonymously.
 */
export function useShareEdits(id: string | undefined) {
  const before = useRef<string | null>(null);
  useEffect(() => {
    const find = () => useStore.getState().workouts.find((w) => w.id === id);
    const start = find();
    before.current = start ? JSON.stringify(correctionOf(start)) : null;
    return () => {
      const end = find();
      const fix = end ? correctionOf(end) : null;
      if (fix && JSON.stringify(fix) !== before.current) void sendCorrection(fix);
    };
  }, [id]);
}
