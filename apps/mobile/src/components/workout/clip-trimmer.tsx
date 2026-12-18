import { useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoThumbnail } from 'expo-video';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Modal, PanResponder, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ui/action-button';
import { Icon } from '@/components/ui/icon';
import { ChevronLeft, ChevronRight, RotateCcw, X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { StreamPlayer, type StreamPlayerHandle } from '@/components/workout/stream-player';
import { haptic } from '@/lib/feedback';
import { officialName, officialOf, officialSource, type OfficialVideo, type StreamCommand, type StreamMessage } from '@/lib/stream';
import { playerRefused, playerSource } from '@/lib/stream-video';
import { useColor } from '@/lib/theme';

type Clip = { start: number; end: number };

const HANDLE_W = 18;
const STRIP_H = 56;
const FRAME_COUNT = 10;
/** Shortest clip the handles allow. */
const MIN_LEN = 0.5;
/** While a handle moves, TikTok's player is moved at most this often (each move is a message to its page). */
const TIKTOK_SEEK_MS = 250;

/** "0:07.4". Rounded to tenths first, so 59.96 s reads 1:00.0, not 0:60.0. */
const fmt = (t: number) => {
  const tenths = Math.round(t * 10);
  const m = Math.floor(tenths / 600);
  const s = (tenths - m * 600) / 10;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

/** The clip the handles allow in a video this long. No clip yet: the first few seconds, so there's something to drag. */
function fit(r: Clip | null, d: number): Clip {
  const c = r ?? { start: 0, end: Math.min(d, 5) };
  return { start: Math.max(0, Math.min(c.start, d - MIN_LEN)), end: Math.min(d, Math.max(c.end, c.start + MIN_LEN)) };
}

/**
 * Full-screen trimmer for one exercise's clip, after the iOS Photos trimmer: the clip loops on top,
 * the whole video's filmstrip sits below with a frame around the kept part. Dragging either end of
 * the frame pauses and shows that exact frame above; letting go loops the new clip again.
 * A streamed YouTube video (or a TikTok our player can't have) previews in its own official player,
 * which gives no filmstrip.
 */
export function ClipTrimmer({
  uri,
  clip,
  title,
  visible,
  onClose,
  onSave,
}: {
  uri: string;
  clip: Clip | null | undefined;
  /** The exercise's name, under "Trim clip". */
  title?: string;
  visible: boolean;
  onClose: () => void;
  onSave: (clip: Clip) => void;
}) {
  const official = officialOf(uri);
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      {visible ? (
        official ? (
          <OfficialTrimmer video={official} initial={clip ?? null} title={title} onClose={onClose} onSave={onSave} />
        ) : (
          <NativeTrimmer uri={uri} initial={clip ?? null} title={title} onClose={onClose} onSave={onSave} />
        )
      ) : null}
    </Modal>
  );
}

type TrimmerProps = { initial: Clip | null; title?: string; onClose: () => void; onSave: (clip: Clip) => void };

/** The kept part and which handle is held, with a copy the pan handlers and player events read right away. */
function useTrim(initial: Clip | null) {
  const [range, setRange] = useState<Clip | null>(initial);
  const [dragging, setDragging] = useState<'start' | 'end' | null>(null);
  const live = useRef({ range, dragging });
  live.current = { range, dragging };
  return { range, setRange, dragging, setDragging, live };
}
type Trim = ReturnType<typeof useTrim>;

/** Our own player: plays the video's address, with a filmstrip from its frames. */
function NativeTrimmer({ uri, initial, title, onClose, onSave }: TrimmerProps & { uri: string }) {
  const trim = useTrim(initial);
  // A TikTok's address goes with TikTok's visitor cookie (lib/stream-video).
  const player = useVideoPlayer(playerSource(uri), (p) => {
    p.muted = true;
    p.loop = false;
    p.timeUpdateEventInterval = 0.05;
  });
  const [duration, setDuration] = useState(0);
  const [now, setNow] = useState(initial?.start ?? 0);
  const [thumbs, setThumbs] = useState<VideoThumbnail[]>([]);

  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (status === 'error') playerRefused(uri, error?.message);
    if (status !== 'readyToPlay' || duration) return;
    const d = player.duration;
    if (!d) return;
    setDuration(d);
    const r = fit(trim.live.current.range, d);
    trim.live.current.range = r;
    trim.setRange(r);
    player.currentTime = r.start;
    player.play();
    if (Platform.OS !== 'web') {
      const times = Array.from({ length: FRAME_COUNT }, (_, i) => ((i + 0.5) * d) / FRAME_COUNT);
      player
        .generateThumbnailsAsync(times, { maxWidth: 160 })
        .then(setThumbs)
        .catch(() => setThumbs([]));
    }
  });

  // Loops the kept part while nobody is dragging.
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const { range: r, dragging: d } = trim.live.current;
    if (d || !r) return;
    setNow(currentTime);
    if (currentTime >= r.end - 0.03 || currentTime < r.start - 0.3) player.currentTime = r.start;
  });
  useEventListener(player, 'playToEnd', () => {
    const r = trim.live.current.range;
    player.currentTime = r?.start ?? 0;
    player.play();
  });

  useEffect(() => () => player.pause(), [player]);

  return (
    <TrimFrame
      trim={trim}
      initial={initial}
      title={title}
      duration={duration}
      now={now}
      thumbs={thumbs}
      preview={<VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />}
      hold={(t) => {
        player.pause();
        player.scrubbingModeOptions = { scrubbingModeEnabled: true };
        player.currentTime = t;
      }}
      scrub={(t) => {
        // Shows the exact frame the handle sits on.
        player.currentTime = t;
      }}
      loop={(r) => {
        player.scrubbingModeOptions = { scrubbingModeEnabled: false };
        player.currentTime = r.start;
        player.play();
      }}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

/**
 * A streamed TikTok or YouTube video: only its own player plays it, so the preview is that player
 * (muted, without its controls) driven by our handles. It gives no frames, so the strip is plain, and
 * it's told where to show at most a few times a second while a handle moves. It never pauses: TikTok's
 * player covers itself with "More videos on TikTok" when it does.
 */
function OfficialTrimmer({ video, initial, title, onClose, onSave }: TrimmerProps & { video: OfficialVideo }) {
  const trim = useTrim(initial);
  const page = useRef<StreamPlayerHandle>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const source = useMemo(() => officialSource(video), [video.platform, video.id]);
  const name = officialName(video);
  const [duration, setDuration] = useState(0);
  const [now, setNow] = useState(initial?.start ?? 0);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = useRef(false);
  const length = useRef(0);
  const lastSeek = useRef(0);
  const waiting = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const send = (c: StreamCommand) => page.current?.send(c);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const onMessage = (m: StreamMessage) => {
    if (m.type === 'ready' && !ready.current) {
      ready.current = true;
      send({ type: 'mute', on: true });
      const r = trim.live.current.range;
      if (r) send({ type: 'clip', clip: r, loop: true });
      send({ type: 'play' });
    }
    // TikTok's player only tells the length once it plays.
    if ((m.type === 'ready' || m.type === 'time') && m.d > 0 && !length.current) {
      length.current = m.d;
      setDuration(m.d);
      const r = fit(trim.live.current.range, m.d);
      trim.live.current.range = r;
      trim.setRange(r);
      if (!trim.live.current.dragging) send({ type: 'clip', clip: r, loop: true });
    }
    if (m.type === 'time' && !trim.live.current.dragging) setNow(m.t);
    if (m.type === 'error') setProblem(m.message);
  };

  /** Moves TikTok's player to t, at most every TIKTOK_SEEK_MS; the last position always goes through. */
  const seekSoon = (t: number) => {
    waiting.current = t;
    if (timer.current) return;
    const wait = Math.max(0, TIKTOK_SEEK_MS - (Date.now() - lastSeek.current));
    timer.current = setTimeout(() => {
      timer.current = null;
      if (waiting.current == null) return;
      lastSeek.current = Date.now();
      send({ type: 'seek', t: waiting.current });
      waiting.current = null;
    }, wait);
  };

  return (
    <TrimFrame
      trim={trim}
      initial={initial}
      title={title}
      duration={duration}
      now={now}
      thumbs={[]}
      stripNote={problem ?? (duration ? `${name} gives no film strip: its player follows the handles` : `Waiting for ${name}’s player…`)}
      preview={
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <StreamPlayer ref={page} source={source} onMessage={onMessage} />
        </View>
      }
      hold={(t) => {
        send({ type: 'clip', clip: null, loop: false });
        seekSoon(t);
      }}
      scrub={seekSoon}
      loop={(r) => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        waiting.current = null;
        send({ type: 'clip', clip: r, loop: true });
        send({ type: 'play' });
      }}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

/** The trimmer's screen and handles; the preview player is the caller's. */
function TrimFrame({
  trim,
  initial,
  title,
  duration,
  now,
  thumbs,
  stripNote,
  preview,
  hold,
  scrub,
  loop,
  onClose,
  onSave,
}: {
  trim: Trim;
  initial: Clip | null;
  title?: string;
  /** The video's length; 0 until the player knows it. */
  duration: number;
  /** Where the clip is playing, for the playhead. */
  now: number;
  thumbs: VideoThumbnail[];
  /** Shown on the strip when it has no frames. */
  stripNote?: string;
  preview: ReactNode;
  /** A handle was grabbed at t: stop there. */
  hold: (t: number) => void;
  /** The handle moved to t: show that frame. */
  scrub: (t: number) => void;
  /** Let go: loop the clip from its start. */
  loop: (r: Clip) => void;
  onClose: () => void;
  onSave: (clip: Clip) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const accent = useColor('accent');
  const { range, setRange, dragging, setDragging, live } = trim;
  // The latest player calls, for the pan handlers, which are created once.
  const calls = useRef({ hold, scrub, loop, duration });
  calls.current = { hold, scrub, loop, duration };

  const trackW = width - 32 - HANDLE_W * 2;
  const toX = (t: number) => (duration ? (t / duration) * trackW : 0);

  const grab = useRef(0);
  const pan = (edge: 'start' | 'end') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const r = live.current.range;
        if (!r) return;
        grab.current = r[edge];
        live.current.dragging = edge;
        setDragging(edge);
        calls.current.hold(r[edge]);
        haptic.select();
      },
      onPanResponderMove: (_, g) => {
        const r = live.current.range;
        const d = calls.current.duration;
        if (!r || !d) return;
        const t0 = grab.current + (g.dx / trackW) * d;
        const t = edge === 'start' ? Math.max(0, Math.min(t0, r.end - MIN_LEN)) : Math.min(d, Math.max(t0, r.start + MIN_LEN));
        if (Math.abs(t - r[edge]) < 0.01) return;
        const next = { ...r, [edge]: Math.round(t * 100) / 100 };
        live.current.range = next;
        setRange(next);
        calls.current.scrub(t);
      },
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  function release() {
    live.current.dragging = null;
    setDragging(null);
    const r = live.current.range;
    if (r) calls.current.loop(r);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const startPan = useMemo(() => pan('start'), [trackW]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const endPan = useMemo(() => pan('end'), [trackW]);

  /** VoiceOver / TalkBack (swipe up or down on a handle) and other non-drag ways in: move an edge by `by` seconds. */
  const nudge = (edge: 'start' | 'end', by: number) => {
    const r = live.current.range;
    const d = calls.current.duration;
    if (!r || !d) return;
    const t0 = r[edge] + by;
    const t = edge === 'start' ? Math.max(0, Math.min(t0, r.end - MIN_LEN)) : Math.min(d, Math.max(t0, r.start + MIN_LEN));
    const next = { ...r, [edge]: Math.round(t * 100) / 100 };
    live.current.range = next;
    setRange(next);
    calls.current.loop(next);
    haptic.select();
  };

  const changed = !!range && (!initial || Math.abs(range.start - initial.start) > 0.01 || Math.abs(range.end - initial.end) > 0.01);
  const previewH = height - insets.top - insets.bottom - 64 - 56 - STRIP_H - 120;
  const previewW = Math.min(width - 32, (previewH * 9) / 16);

  return (
    <View className="flex-1 bg-black" style={{ paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }}>
      <View className="h-16 flex-row items-center justify-between px-4">
        <RoundButton icon={X} label="Cancel" tone="glass" size={40} onPress={onClose} />
        <View className="min-w-0 flex-1 items-center px-3">
          <AppText variant="headline" className="text-white">
            Trim clip
          </AppText>
          {title ? (
            <AppText variant="caption" numberOfLines={1} className="text-[14px] leading-[20px] text-white/70">
              {title}
            </AppText>
          ) : null}
        </View>
        <RoundButton
          icon={RotateCcw}
          label="Reset to the original clip"
          tone="glass"
          size={40}
          disabled={!changed || !initial}
          onPress={() => {
            if (!initial) return;
            live.current.range = initial;
            setRange(initial);
            loop(initial);
          }}
        />
      </View>

      <View className="flex-1 items-center justify-center">
        <View className="overflow-hidden rounded-[24px] bg-white/10" style={{ width: previewW, height: Math.max(0, previewH) }}>
          {preview}
        </View>
      </View>

      <View className="items-center gap-1 pb-3 pt-4">
        <AppText variant="label" className="text-white/90" style={{ fontVariant: ['tabular-nums'] }}>
          {range ? (dragging ? fmt(range[dragging]) : `${(range.end - range.start).toFixed(1)}s · ${fmt(range.start)} – ${fmt(range.end)}`) : 'Loading…'}
        </AppText>
        {/* Without a film strip, its note sits here: inside the strip, the frame would cover it. */}
        {!thumbs.length && stripNote ? (
          <AppText variant="caption" className="px-4 text-center text-white/60" numberOfLines={2}>
            {stripNote}
          </AppText>
        ) : null}
      </View>

      {/* Filmstrip of the whole video, the kept part framed, the rest dimmed. */}
      <View className="mx-4" style={{ height: STRIP_H + 8 }}>
        <View className="absolute flex-row items-center justify-center overflow-hidden rounded-[12px] bg-white/10" style={{ left: HANDLE_W, right: HANDLE_W, top: 4, height: STRIP_H }}>
          {thumbs.map((t, i) => (
            <Image key={i} source={t} style={{ width: trackW / FRAME_COUNT, height: STRIP_H }} contentFit="cover" />
          ))}
        </View>
        {range && duration ? (
          <>
            <View className="absolute bg-black/60" style={{ left: HANDLE_W, width: toX(range.start), top: 4, height: STRIP_H }} />
            <View className="absolute bg-black/60" style={{ left: HANDLE_W + toX(range.end), right: HANDLE_W, top: 4, height: STRIP_H }} />
            {/* The frame: top and bottom bars between the two handles. */}
            <View
              pointerEvents="none"
              className="absolute"
              style={{ left: HANDLE_W + toX(range.start), width: toX(range.end) - toX(range.start), top: 0, height: STRIP_H + 8, borderTopWidth: 4, borderBottomWidth: 4, borderColor: accent }}
            />
            {/* Playhead while it loops. */}
            {!dragging ? (
              <View pointerEvents="none" className="absolute rounded-full bg-white" style={{ left: HANDLE_W + toX(Math.min(Math.max(now, range.start), range.end)) - 2, width: 4, top: 0, height: STRIP_H + 8 }} />
            ) : null}
            <Handle side="start" x={toX(range.start)} color={accent} handlers={startPan.panHandlers} at={range.start} onNudge={(by) => nudge('start', by)} />
            <Handle side="end" x={HANDLE_W + toX(range.end)} color={accent} handlers={endPan.panHandlers} at={range.end} onNudge={(by) => nudge('end', by)} />
          </>
        ) : null}
      </View>

      <View className="px-4 pt-6">
        <ActionButton size="lg" label="Save clip" isDisabled={!range || !duration} onPress={() => range && (haptic.success(), onSave(range))} />
      </View>
    </View>
  );
}

/** Touch target around each handle: wider than it looks, so it is easy to grab (44 pt). */
const TOUCH_W = 44;

/** Each swipe up or down on a handle with VoiceOver or TalkBack moves it by this much. */
const NUDGE_SEC = 0.1;

function Handle({ side, x, color, handlers, at, onNudge }: { side: 'start' | 'end'; x: number; color: string; handlers: object; at: number; onNudge: (by: number) => void }) {
  const r = side === 'start' ? { borderTopLeftRadius: 10, borderBottomLeftRadius: 10 } : { borderTopRightRadius: 10, borderBottomRightRadius: 10 };
  return (
    <View
      {...handlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={side === 'start' ? 'Clip start' : 'Clip end'}
      accessibilityHint="Drag to trim, or swipe up or down to move it by a tenth of a second"
      accessibilityValue={{ text: `${at.toFixed(1)} seconds` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onNudge(e.nativeEvent.actionName === 'increment' ? NUDGE_SEC : -NUDGE_SEC)}
      className="absolute items-center justify-center"
      style={{ left: x - (TOUCH_W - HANDLE_W) / 2, top: -8, width: TOUCH_W, height: STRIP_H + 24 }}
    >
      <View className="items-center justify-center" style={{ width: HANDLE_W, height: STRIP_H + 8, backgroundColor: color, ...r }}>
        <Icon icon={side === 'start' ? ChevronLeft : ChevronRight} size={12} color="accent-foreground" />
      </View>
    </View>
  );
}
