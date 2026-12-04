import { File } from 'expo-file-system';
import { uid } from './id';
import { dropFile, keepFile } from './local-files';
import { stillForClip } from './player-shots';
import { useStore } from './store';
import type { Workout } from './types';

/**
 * One still per move, kept on this phone with a streamed workout (as its cover is), so the workout page
 * shows every move at once: TikTok's and YouTube's own players play one clip at a time, and only once
 * they've loaded. The stills an import sent wait here until the server names each move's clip; the one
 * nearest each clip is kept and the others deleted. Nothing waits across a restart: those moves show
 * the cover.
 */
type Still = { uri: string; t: number };
const waiting = new Map<string, Still[]>();

const remove = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    // A temporary file: the system clears it anyway.
  }
};

/** Takes over an import's stills, once they're sent: the caller no longer deletes them. */
export function holdStills(workoutId: string, stills: Still[]): void {
  dropHeldStills(workoutId);
  if (stills.length) waiting.set(workoutId, stills);
}

/** The import failed or stopped: its stills go. */
export function dropHeldStills(workoutId: string): void {
  const stills = waiting.get(workoutId);
  waiting.delete(workoutId);
  for (const s of stills ?? []) remove(s.uri);
}

/** The workout with these kept stills on its moves (by exercise id). */
export function withMoveStills(w: Workout, stills: Record<string, string>): Workout {
  return { ...w, blocks: w.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => (stills[e.id] ? { ...e, still: stills[e.id] } : e)) })) };
}

/** The import is done: each move keeps the still nearest its clip, and the others are deleted. */
export async function keepMoveStills(workoutId: string): Promise<void> {
  const stills = waiting.get(workoutId);
  if (!stills) return;
  waiting.delete(workoutId);
  // Still file → where it's kept (two moves can share one).
  const kept = new Map<string, string>();
  try {
    const w = useStore.getState().workouts.find((x) => x.id === workoutId);
    const byMove: Record<string, string> = {};
    for (const b of w?.blocks ?? []) {
      for (const e of b.exercises) {
        // A carousel's clips are times in its own videos: those cards make their stills from them.
        if (!e.clip || e.clip.item != null) continue;
        const s = stillForClip(stills, e.clip);
        if (!s) continue;
        let path = kept.get(s.uri);
        if (!path) {
          path = await keepFile(s.uri, 'stills', `${uid()}.jpg`);
          kept.set(s.uri, path);
        }
        byMove[e.id] = path;
      }
    }
    if (!Object.keys(byMove).length) return;
    // Deleted while the stills were kept: they go too.
    if (!useStore.getState().workouts.some((x) => x.id === workoutId)) throw new Error('gone');
    useStore.getState().update(workoutId, (x) => withMoveStills(x, byMove));
  } catch {
    // Those moves show the cover instead.
    for (const path of kept.values()) dropFile(path);
  } finally {
    for (const s of stills) if (!kept.has(s.uri)) remove(s.uri);
  }
}
