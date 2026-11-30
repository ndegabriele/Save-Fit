import { useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoThumbnail } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ui/action-button';
import { Icon } from '@/components/ui/icon';
import { ChevronLeft, ChevronRight, RotateCcw, X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { mediaUrl } from '@/lib/api';
import { haptic } from '@/lib/feedback';
import { useColor } from '@/lib/theme';

type Clip = { start: number; end: number };

const HANDLE_W = 18;
const STRIP_H = 56;
const FRAME_COUNT = 10;
/** Shortest clip the handles allow. */
const MIN_LEN = 0.5;

/** "0:07.4". Rounded to tenths first, so 59.96 s reads 1:00.0, not 0:60.0. */
const fmt = (t: number) => {
  const tenths = Math.round(t * 10);
  const m = Math.floor(tenths / 600);
  const s = (tenths - m * 600) / 10;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

/**
 * Full-screen trimmer for one exercise's clip, after the iOS Photos trimmer: the clip loops on top,
 * the whole video's filmstrip sits below with a frame around the kept part. Dragging either end of
 * the frame pauses and shows that exact frame above; letting go loops the new clip again.
 */
export function ClipTrimmer({ uri, clip, visible, onClose, onSave }: { uri: string; clip: Clip | null | undefined; visible: boolean; onClose: () => void; onSave: (clip: Clip) => void }) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      {visible ? <Trimmer uri={uri} initial={clip ?? null} onClose={onClose} onSave={onSave} /> : null}
    </Modal>
  );
}

function Trimmer({ uri, initial, onClose, onSave }: { uri: string; initial: Clip | null; onClose: () => void; onSave: (clip: Clip) => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const accent = useColor('accent');

  const src = mediaUrl(uri);
  const player = useVideoPlayer(src ? { uri: src } : null, (p) => {
    p.muted = true;
    p.loop = false;
    p.timeUpdateEventInterval = 0.05;
  });

  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState<Clip | null>(initial);
  const [now, setNow] = useState(initial?.start ?? 0);
  const [thumbs, setThumbs] = useState<VideoThumbnail[]>([]);
  const [dragging, setDragging] = useState<'start' | 'end' | null>(null);

  // The latest values for the pan handlers, which are created once.
  const live = useRef({ range, duration, dragging });
  live.current = { range, duration, dragging };

  const trackW = width - 32 - HANDLE_W * 2;
  const toX = (t: number) => (duration ? (t / duration) * trackW : 0);

  useEventListener(player, 'statusChange', ({ status }) => {
    if (status !== 'readyToPlay' || duration) return;
    const d = player.duration;
    if (!d) return;
    setDuration(d);
    // No clip yet: start with the first few seconds so there is something to drag.
    const r = live.current.range ?? { start: 0, end: Math.min(d, 5) };
    const clamped = { start: Math.max(0, Math.min(r.start, d - MIN_LEN)), end: Math.min(d, Math.max(r.end, r.start + MIN_LEN)) };
    setRange(clamped);
    player.currentTime = clamped.start;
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
    const { range: r, dragging: d } = live.current;
    if (d || !r) return;
    setNow(currentTime);
    if (currentTime >= r.end - 0.03 || currentTime < r.start - 0.3) player.currentTime = r.start;
  });
  useEventListener(player, 'playToEnd', () => {
    const r = live.current.range;
    player.currentTime = r?.start ?? 0;
    player.play();
  });

  const pan = (edge: 'start' | 'end') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { range: r } = live.current;
        if (!r) return;
        grab.current = r[edge];
        setDragging(edge);
        player.pause();
        player.scrubbingModeOptions = { scrubbingModeEnabled: true };
        player.currentTime = r[edge];
        haptic.select();
      },
      onPanResponderMove: (_, g) => {
        const { range: r, duration: d } = live.current;
        if (!r || !d) return;
        const t0 = grab.current + (g.dx / trackW) * d;
        const t = edge === 'start' ? Math.max(0, Math.min(t0, r.end - MIN_LEN)) : Math.min(d, Math.max(t0, r.start + MIN_LEN));
        if (Math.abs(t - r[edge]) < 0.01) return;
        const next = { ...r, [edge]: Math.round(t * 100) / 100 };
        live.current.range = next;
        setRange(next);
        setNow(t);
        // Shows the exact frame the handle sits on.
        player.currentTime = t;
      },
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  const grab = useRef(0);
  function release() {
    setDragging(null);
    player.scrubbingModeOptions = { scrubbingModeEnabled: false };
    const r = live.current.range;
    if (r) player.currentTime = r.start;
    player.play();
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const startPan = useMemo(() => pan('start'), [trackW, player]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const endPan = useMemo(() => pan('end'), [trackW, player]);

  useEffect(() => () => player.pause(), [player]);

  const changed = !!range && (!initial || Math.abs(range.start - initial.start) > 0.01 || Math.abs(range.end - initial.end) > 0.01);
  const previewH = height - insets.top - insets.bottom - 64 - 56 - STRIP_H - 120;
  const previewW = Math.min(width - 32, (previewH * 9) / 16);

  return (
    <View className="flex-1 bg-black" style={{ paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }}>
      <View className="h-16 flex-row items-center justify-between px-4">
        <RoundButton icon={X} label="Cancel" tone="glass" size={40} onPress={onClose} />
        <AppText variant="headline" className="text-white">
          Trim clip
        </AppText>
        <RoundButton icon={RotateCcw} label="Reset to the original clip" tone="glass" size={40} disabled={!changed || !initial} onPress={() => initial && (setRange(initial), (player.currentTime = initial.start))} />
      </View>

      <View className="flex-1 items-center justify-center">
        <View className="overflow-hidden rounded-[24px] bg-white/10" style={{ width: previewW, height: Math.max(0, previewH) }}>
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
        </View>
      </View>

      <View className="items-center pb-3 pt-4">
        <AppText variant="label" className="text-white/90" style={{ fontVariant: ['tabular-nums'] }}>
          {range ? (dragging ? fmt(range[dragging]) : `${(range.end - range.start).toFixed(1)}s · ${fmt(range.start)} – ${fmt(range.end)}`) : 'Loading…'}
        </AppText>
      </View>

      {/* Filmstrip of the whole video, the kept part framed, the rest dimmed. */}
      <View className="mx-4" style={{ height: STRIP_H + 8 }}>
        <View className="absolute flex-row overflow-hidden rounded-[12px] bg-white/10" style={{ left: HANDLE_W, right: HANDLE_W, top: 4, height: STRIP_H }}>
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
            <Handle side="start" x={toX(range.start)} color={accent} handlers={startPan.panHandlers} />
            <Handle side="end" x={HANDLE_W + toX(range.end)} color={accent} handlers={endPan.panHandlers} />
          </>
        ) : null}
      </View>

      <View className="px-4 pt-6">
        <ActionButton size="lg" label="Save clip" isDisabled={!range} onPress={() => range && (haptic.success(), onSave(range))} />
      </View>
    </View>
  );
}

/** Touch target around each handle: wider than it looks, so it is easy to grab (44 pt). */
const TOUCH_W = 44;

function Handle({ side, x, color, handlers }: { side: 'start' | 'end'; x: number; color: string; handlers: object }) {
  const r = side === 'start' ? { borderTopLeftRadius: 10, borderBottomLeftRadius: 10 } : { borderTopRightRadius: 10, borderBottomRightRadius: 10 };
  return (
    <View
      {...handlers}
      accessibilityLabel={side === 'start' ? 'Clip start, drag to trim' : 'Clip end, drag to trim'}
      className="absolute items-center justify-center"
      style={{ left: x - (TOUCH_W - HANDLE_W) / 2, top: -8, width: TOUCH_W, height: STRIP_H + 24 }}
    >
      <View className="items-center justify-center" style={{ width: HANDLE_W, height: STRIP_H + 8, backgroundColor: color, ...r }}>
        <Icon icon={side === 'start' ? ChevronLeft : ChevronRight} size={12} color="accent-foreground" weight="bold" />
      </View>
    </View>
  );
}
