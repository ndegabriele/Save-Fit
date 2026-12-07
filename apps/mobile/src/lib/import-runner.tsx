import { useEffect, useRef } from 'react';
import { ensureAccount } from './account';
import { getImport, startImport, startStreamImport, startUploadImport, type ImportStage, type LocalVideo, type StreamedPostInput } from './api';
import { haptic, play } from './feedback';
import { dropHeldStills, keepMoveStills } from './move-stills';
import { useStore } from './store';
import { isReadingOnPhone, retryStreamImport } from './stream-import';
import type { SourceItem } from './types';

const POLL_MS = 2500;
/** A job still running after this long is stuck (server crashed mid-way, laptop asleep...). */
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
    else useStore.getState().failImport(workoutId, 'This post can’t be read again. Share it to Save Fit once more.');
    return;
  }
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
        }
      }
      const pending = useStore.getState().workouts.filter((w) => w.status === 'processing' && w.jobId);
      if (!pending.length) return;
      busy.current = true;
      const { completeImport, failImport, setStage } = useStore.getState();
      // finally: one unexpected error must not leave `busy` set and stop polling for good.
      try {
      await Promise.all(
        pending.map(async (w) => {
          if (Date.now() - w.updatedAt > GIVE_UP_MS) {
            failImport(w.id, 'This import took too long. Check the server is running, then try again.');
            dropHeldStills(w.id);
            return;
          }
          try {
            const job = await getImport(w.jobId as string);
            if (job.status === 'done' && job.workout) {
              try {
                completeImport(w.id, job.workout);
              } catch {
                // A malformed result would otherwise be fetched (and fail) forever.
                failImport(w.id, 'The workout came back in a shape Save Fit can’t read. Try again.');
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
            } else {
              setStage(w.id, job.stage as ImportStage);
            }
          } catch (e) {
            // A 404 means the server restarted and lost the job. Network blips just retry on the next tick.
            if (e instanceof Error && /404|not found/i.test(e.message)) {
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
