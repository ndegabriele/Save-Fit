import { File } from 'expo-file-system';
import { Button } from 'heroui-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, PixelRatio, useWindowDimensions, View, type HostInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { AppText } from '@/components/ui/text';
import { StreamPlayer, type StreamPlayerHandle } from '@/components/workout/stream-player';
import { FRAME_W, looksBlank, MARK_W, markWaitMs, MAX_FRAMES, MAX_MARKS, playerTime, shotSpacing, shotsLine, SHOTS_LIMIT_MS, snapSize, thinned } from '@/lib/player-shots';
import { officialName, officialSource, type OfficialVideo, type StreamMessage } from '@/lib/stream';

/** A snapshot file on the phone, and where in the video it was taken. */
export type Shot = { uri: string; t: number };

/** What snapshots of an official player gave: stills and marks along the video, for an import. */
export type PlayerShots = {
  frames: Shot[];
  marks: Shot[];
  /** The video's length as its player said, and how far the snapshots got. */
  duration: number;
  reached: number;
  /** The snapshots show nothing: iOS drew the player's video black or empty. */
  blank: boolean;
  line: string;
};

type Job = {
  video: OfficialVideo;
  /** A tall video (TikTok, a Short): the player is shaped like a phone's screen, otherwise like a TV's. */
  upright: boolean;
  /** How fast to play it: the player may round it to a speed it has. */
  rate: number;
  onProgress?: (t: number, d: number) => void;
  resolve: (shots: PlayerShots) => void;
  reject: (e: Error) => void;
};

/** Longest wait for the player to say it's ready, and then to play. */
const READY_MS = 20_000;
const PLAY_MS = 10_000;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const fileUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);
const sizeOf = (uri: string) => {
  try {
    return new File(uri).size;
  } catch {
    return 0;
  }
};
const remove = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    // A temporary file: the system clears it anyway.
  }
};

/** Deletes the snapshot files of a take that isn't sent after all. */
export const discardShots = (shots: PlayerShots | null | undefined) => {
  for (const s of [...(shots?.frames ?? []), ...(shots?.marks ?? [])]) remove(s.uri);
};

/** "0:07" */
const clockText = (t: number) => {
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Stills from TikTok's or YouTube's own player, which never hands the app its video: `take` shows the
 * player full screen, plays the video once from the start, muted and as fast as asked (YouTube's player up
 * to 2×; TikTok's through our helper inside it, iOS only), and snapshots what it shows (see
 * lib/player-shots). Render `element` on the screen that takes them.
 */
export function usePlayerStills({ look = 'test' }: { look?: StillsLook } = {}) {
  const [job, setJob] = useState<Job | null>(null);
  const take = useCallback(
    (video: OfficialVideo, { upright, rate = 1, onProgress }: { upright: boolean; rate?: number; onProgress?: (t: number, d: number) => void }) =>
      new Promise<PlayerShots>((resolve, reject) => {
        setJob({
          video,
          upright,
          rate,
          onProgress,
          resolve: (shots) => {
            setJob(null);
            resolve(shots);
          },
          reject: (e) => {
            setJob(null);
            reject(e);
          },
        });
      }),
    [],
  );
  return { take, taking: !!job, element: job ? <Snapshots job={job} look={look} /> : null };
}

/**
 * How the take looks: `test` (Dev save workout) shows the player's name, the clock, the speed and the stills
 * counted; `app` (a normal Save workout) shows only what a person needs: what's happening and how far along.
 */
export type StillsLook = 'test' | 'app';

function Snapshots({ job, look }: { job: Job; look: StillsLook }) {
  const { width: screenW, height: screenH } = useWindowDimensions();
  const box = useRef<HostInstance>(null);
  const player = useRef<StreamPlayerHandle>(null);
  const source = useMemo(() => officialSource(job.video), [job.video]);
  const name = officialName(job.video);
  const [live, setLive] = useState(false);
  const [shown, setShown] = useState({ t: 0, d: 0, r: 1, stills: 0 });
  const stop = useRef(false);
  const mounted = useRef(true);
  const started = useRef(false);
  const clock = useRef({ t: 0, d: 0, at: 0, r: 1, playing: false, ready: false, ended: false, error: null as string | null });

  // As big as fits under the words: shaped like the video, in whole points.
  const roomW = screenW - 48;
  const roomH = screenH - 300;
  const boxW = Math.floor(job.upright ? Math.min(roomW, (roomH * 9) / 16) : Math.min(roomW, (roomH * 16) / 9));
  const boxH = Math.round(job.upright ? (boxW * 16) / 9 : (boxW * 9) / 16);

  const onMessage = (m: StreamMessage) => {
    const c = clock.current;
    if (m.type === 'ready') {
      c.ready = true;
      if (m.d) c.d = m.d;
    } else if (m.type === 'time') {
      // Moving on counts as playing, whatever the player last said about its state.
      const moved = m.t > c.t + 0.05 && m.t - c.t < 2;
      c.t = m.t;
      if (m.d) c.d = m.d;
      c.at = Date.now();
      if (m.r && m.r > 0) c.r = m.r;
      c.playing = !m.paused || moved;
    } else if (m.type === 'event') {
      if (/^(state|onStateChange) 0$/.test(m.name)) c.ended = true;
    } else if (m.type === 'error') c.error = m.message;
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    // Once, even when React mounts the screen twice while developing.
    if (started.current) return;
    started.current = true;
    const made: string[] = [];
    // How long snapshots take on this phone: that's what limits how fast a video can play for them.
    const timing = { total: 0, count: 0 };
    const snap = async (px: number, quality: number) => {
      const size = snapSize({ width: boxW, height: boxH }, px, PixelRatio.get());
      const began = Date.now();
      const uri = fileUri(await captureRef(box, { format: 'jpg', quality, result: 'tmpfile', ...size }));
      timing.total += Date.now() - began;
      timing.count += 1;
      made.push(uri);
      return uri;
    };
    const gone = () => !mounted.current;

    const run = async (): Promise<PlayerShots> => {
      // What a snapshot of nothing weighs: the box while it's still empty.
      await wait(300);
      const empty = await snap(MARK_W, 0.5);
      const emptyBytes = sizeOf(empty);
      remove(empty);
      setLive(true);

      const c = clock.current;
      const began = Date.now();
      while (!c.ready) {
        if (gone() || stop.current) throw new Error('stopped before the player started');
        if (Date.now() - began > READY_MS) throw new Error(c.error ?? `${name}’s player didn’t start`);
        await wait(100);
      }
      player.current?.send({ type: 'seek', t: 0 });
      player.current?.send({ type: 'play' });
      if (job.rate !== 1) player.current?.send({ type: 'rate', r: job.rate });
      const asked = Date.now();
      while (!c.playing) {
        if (gone() || stop.current) throw new Error('stopped before the video played');
        if (Date.now() - asked > PLAY_MS) throw new Error(c.error ?? `${name}’s player didn’t play`);
        await wait(100);
      }
      // From the start: it may have played a moment by itself before the jump back.
      while (c.t > 1.5 && Date.now() - asked < PLAY_MS / 2) await wait(100);
      c.ended = false;

      const frames: Shot[] = [];
      const marks: Shot[] = [];
      const markBytes: number[] = [];
      let nextFrame = 0;
      let last = -1;
      let second = -1;
      let why = 'to the end';
      const from = Date.now();
      const startT = playerTime(c, from);
      for (;;) {
        const tickAt = Date.now();
        const now = playerTime(c, tickAt);
        if (gone()) throw new Error('stopped: the screen closed');
        if (stop.current) {
          why = 'stopped by you';
          break;
        }
        // It ended, or started over by itself.
        if (c.ended || (last >= 0 && now < last - 1) || (c.d && now >= c.d - 0.1)) break;
        // Times only go forward, even when the player's report lands a moment behind our guess.
        const t = Math.max(now, last);
        if (tickAt - from > SHOTS_LIMIT_MS) {
          why = 'at the time limit';
          break;
        }
        const spacing = shotSpacing(c.d);
        const mark = await snap(MARK_W, 0.5);
        marks.push({ uri: mark, t: Math.round(t * 1000) / 1000 });
        markBytes.push(sizeOf(mark));
        if (t >= nextFrame) {
          frames.push({ uri: await snap(FRAME_W, 0.7), t: Math.round(t * 10) / 10 });
          nextFrame = t + spacing.frame;
        }
        last = t;
        setShown({ t, d: c.d, r: c.r, stills: frames.length });
        if (Math.floor(t) !== second) {
          second = Math.floor(t);
          job.onProgress?.(t, c.d);
        }
        const rest = markWaitMs(spacing.mark, c.r) - (Date.now() - tickAt);
        if (rest > 0) await wait(rest);
      }

      // No more than the server takes, spread over the whole video.
      const keptFrames = thinned(frames, MAX_FRAMES);
      const keptMarks = thinned(marks, MAX_MARKS);
      for (const s of [...frames, ...marks]) if (!keptFrames.includes(s) && !keptMarks.includes(s)) remove(s.uri);
      const reached = Math.max(0, last);
      const blank = looksBlank(markBytes, emptyBytes);
      return {
        frames: keptFrames,
        marks: keptMarks,
        duration: c.d || reached,
        reached,
        blank,
        line: shotsLine({ frames: keptFrames.length, marks: keptMarks.length, reached, duration: c.d, rate: c.r, why, snapMs: timing.count ? timing.total / timing.count : 0, markBytes, emptyBytes, loopMs: Date.now() - from, startT }),
      };
    };

    run().then(job.resolve, (e: unknown) => {
      for (const uri of made) remove(uri);
      job.reject(e instanceof Error ? e : new Error(String(e)));
    });
    // The box's size is fixed for the take.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal
      visible
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        stop.current = true;
      }}
      statusBarTranslucent
    >
      {look === 'app' ? (
        <View className="flex-1 items-center justify-center gap-6 bg-black px-6">
          <View className="items-center gap-2">
            <AppText variant="headline" className="text-center text-white">
              Preparing your workout
            </AppText>
            <AppText variant="caption" className="text-center text-white/60">
              Watching the video once, muted, to spot each move.
            </AppText>
          </View>
          {/* What's snapshot: only the player, nothing of ours over it. */}
          <View ref={box} collapsable={false} pointerEvents="none" style={{ width: boxW, height: boxH, backgroundColor: '#000' }}>
            {live ? <StreamPlayer ref={player} source={source} onMessage={onMessage} tiktokFrame /> : null}
          </View>
          {/* How far along, as a thin lime bar: no clock, speed or counts here. */}
          <View className="h-1 overflow-hidden rounded-full bg-white/15" style={{ width: boxW }}>
            <View className="h-1 rounded-full bg-accent" style={{ width: shown.d ? Math.min(boxW, Math.round((boxW * shown.t) / shown.d)) : 0 }} />
          </View>
          <Button
            variant="tertiary"
            onPress={() => {
              stop.current = true;
            }}
          >
            <Button.Label className="text-white">Finish now</Button.Label>
          </Button>
        </View>
      ) : (
        <View className="flex-1 items-center justify-center gap-6 bg-black px-6">
          <View className="items-center gap-2">
            <AppText variant="headline" className="text-center text-white">
              Taking stills from {name}’s player
            </AppText>
            <AppText variant="caption" className="text-center text-white/60">
              {job.rate > 1 ? 'It plays the video once, muted and sped up, and keeps a still about every second of it.' : 'It plays the video once, muted, and keeps a still about every second.'}
            </AppText>
          </View>
          {/* What's snapshot: only the player, nothing of ours over it. */}
          <View ref={box} collapsable={false} pointerEvents="none" style={{ width: boxW, height: boxH, backgroundColor: '#000' }}>
            {/* TikTok's player gets our helper inside it, which plays its video faster than TikTok's own controls allow. */}
            {live ? <StreamPlayer ref={player} source={source} onMessage={onMessage} tiktokFrame /> : null}
          </View>
          <AppText variant="label" className="text-white/80" style={{ fontVariant: ['tabular-nums'] }}>
            {shown.d
              ? `${clockText(shown.t)} of ${clockText(shown.d)}${shown.r > 1.01 ? ` at ${Math.round(shown.r * 100) / 100}×` : ''} · ${shown.stills} ${shown.stills === 1 ? 'still' : 'stills'}`
              : `Starting ${name}’s player…`}
          </AppText>
          <Button
            variant="secondary"
            onPress={() => {
              stop.current = true;
            }}
          >
            <Button.Label>Stop here</Button.Label>
          </Button>
        </View>
      )}
    </Modal>
  );
}
