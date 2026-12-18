import { useEffect, useRef } from 'react';
import { ensureAccount } from './account';
import { ApiError, cancelImport, getImport, startImport, startStreamImport, startUploadImport, type ImportStage, type LocalVideo, type StreamedPostInput } from './api';
import { haptic, play } from './feedback';
import { dropHeldStills, keepMoveStills } from './move-stills';
import { useStore } from './store';
import { currentSession, loadSession } from './session';
import { isReadingOnPhone, retryStreamImport } from './stream-import';
import type { SourceItem } from './types';

const POLL_MS = 2500;
/**
 * A job the server still calls pending after this long is stuck (server crashed mid-way, laptop asleep...).
 * Only the server's own answer counts: a phone that was closed for an hour asks first, and gets its
 * finished workout.
 */
const GIVE_UP_MS = 20 * 60_000;

/**
 * Starts an import on the server and adds a "processing" card to the library.
 * The user can leave the import screen; ImportRunner keeps polling.
 */
export async function beginImport(input: { url?: string | null; text?: string | null; video?: LocalVideo | null }): Promise<string> {
  // The server takes the conversion from this account; make sure there is one (first launch offline).
  await ensureAccount();
  if (input.video) {
    const job = await startUploadImport({ video: input.video, text: input.text });
    void ensureAccount();
    return useStore.getState().addProcessing({ text: input.text, jobId: job.id, uploadJobId: job.id });
  }
  const job = await startImport(input);
  // Shows the conversion just used.
  void ensureAccount();
  return useStore.getState().addProcessing({ url: input.url, text: input.text, jobId: job.id });
}

/**
 * Starts the import of a post the phone streams (its caption and stills or photos, never the video) and
 * adds its "processing" card, which keeps the cover and the coach's picture the phone kept. The workout
 * plays from the original post.
 */
export async function beginStreamImport(
  input: StreamedPostInput & { thumbnailUrl?: string | null; avatarUrl?: string | null; items?: SourceItem[] | null },
): Promise<string> {
  await ensureAccount();
  const job = await startStreamImport(input);
  void ensureAccount();
  return useStore.getState().addProcessing({
    url: input.url,
    text: input.text,
    jobId: job.id,
    stream: { thumbnailUrl: input.thumbnailUrl ?? null, avatarUrl: input.avatarUrl ?? null, items: input.items ?? null },
  });
}

/** Starts a failed import again. Never throws: a server that can't be reached shows on the card instead. */
export async function retryImport(workoutId: string): Promise<void> {
  const w = useStore.getState().workouts.find((x) => x.id === workoutId);
  if (!w) return;
  // A streamed post has to be read on the phone again (the server never fetches it).
  if (w.source?.streamed) {
    if (w.source.url) retryStreamImport(workoutId);
    else useStore.getState().failImport(workoutId, 'This post can’t be read again. Share it to wodstash once more.');
    return;
  }
  // Locked straight away (the card turns into "processing"), so a second tap can't start a second job.
  if (w.status !== 'failed') return;
  useStore.getState().update(workoutId, (x) => ({ ...x, status: 'processing', jobId: null, jobStage: 'queued', error: null, updatedAt: Date.now() }));
  try {
    await ensureAccount();
    const job = w.uploadJobId
      ? await startUploadImport({ fromJob: w.uploadJobId, text: w.sharedText })
      : await startImport({ url: w.source?.url, text: w.sharedText });
    useStore.getState().update(workoutId, (x) => ({ ...x, status: 'processing', jobId: job.id, jobStage: 'queued', error: null, updatedAt: Date.now() }));
  } catch (e) {
    useStore.getState().failImport(workoutId, e instanceof Error ? e.message : 'Couldn’t reach the server. Try again.');
  }
}

/**
 * Removes a card from the library. One still being imported is stopped on the server too: 'stopped'
 * when that was in time (no AI call, the workout comes back), 'counted' when the AI was already
 * writing it (it still counts).
 */
export async function removeImport(workoutId: string): Promise<'removed' | 'stopped' | 'counted'> {
  const w = useStore.getState().workouts.find((x) => x.id === workoutId);
  useStore.getState().remove(workoutId);
  if (!w || w.status !== 'processing') return 'removed';
  dropHeldStills(workoutId);
  // Still being read on this phone: nothing was sent yet (the reading stops when it finds the card gone).
  if (!w.jobId) return 'stopped';
  const stopped = await cancelImport(w.jobId);
  void ensureAccount();
  return stopped ? 'stopped' : 'counted';
}

/** Mounted once at the root. Polls every processing workout until it is ready or failed. */
export function ImportRunner() {
  const busy = useRef(false);

  useEffect(() => {
    const tick = async () => {
      if (busy.current) return;
      // A post the phone was reading when the app closed: its reading stopped with it.
      for (const w of useStore.getState().workouts) {
        if (w.status === 'processing' && !w.jobId && w.source?.streamed && !isReadingOnPhone(w.id)) {
          useStore.getState().failImport(w.id, 'The app closed while it read this post. Tap Try again.');
        } else if (w.status === 'processing' && !w.jobId && !w.source?.streamed && Date.now() - w.updatedAt > 2 * 60_000) {
          // Try again was tapped but the app closed before the server answered.
          useStore.getState().failImport(w.id, 'The app closed before this import started. Tap Try again.');
        }
      }
      const pending = useStore.getState().workouts.filter((w) => w.status === 'processing' && w.jobId);
      if (!pending.length) return;
      busy.current = true;
      // The server only shows an import to the account that started it: never ask before the
      // session is read from the Keychain (right after a cold launch it may not be yet).
      await loadSession().catch(() => null);
      const { completeImport, failImport, setStage } = useStore.getState();
      // finally: one unexpected error must not leave `busy` set and stop polling for good.
      try {
      await Promise.all(
        pending.map(async (w) => {
          try {
            const job = await getImport(w.jobId as string);
            if (job.status === 'done' && job.workout) {
              try {
                completeImport(w.id, job.workout);
              } catch {
                // A malformed result would otherwise be fetched (and fail) forever.
                failImport(w.id, 'The workout came back in a shape wodstash can’t read. Try again.');
                dropHeldStills(w.id);
                return;
              }
              // A streamed post: each move keeps one of the stills it was read from, for its card.
              void keepMoveStills(w.id);
              haptic.success();
              play('done');
              void ensureAccount();
            } else if (job.status === 'failed') {
              failImport(w.id, job.error ?? 'The server could not read this video.');
              dropHeldStills(w.id);
              // A failed import gives its conversion back.
              void ensureAccount();
            } else if (Date.now() - w.updatedAt > GIVE_UP_MS) {
              failImport(w.id, 'This import took too long. Try again.');
              dropHeldStills(w.id);
            } else {
              setStage(w.id, job.stage as ImportStage);
            }
          } catch (e) {
            // Only a definite "not found", asked with this phone's session, means the server lost the job.
            // Offline or a server that's down: keep the card and ask again on the next tick.
            if (e instanceof ApiError && e.status === 404 && currentSession()) {
              failImport(w.id, 'The import was interrupted. Try again.');
              dropHeldStills(w.id);
            }
          }
        }),
      );
      } finally {
        busy.current = false;
      }
    };
    const id = setInterval(tick, POLL_MS);
    void tick();
    return () => clearInterval(id);
  }, []);

  return null;
}
