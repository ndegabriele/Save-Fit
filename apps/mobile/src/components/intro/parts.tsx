import { cn } from 'heroui-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, Line, RadialGradient, Rect, Stop } from 'react-native-svg';
import { toHex, useColor } from '@/lib/theme';
import { Icon } from '@/components/ui/icon';
import { Comment, Heart, Share } from '@/components/ui/icons';
import { AppText } from '@/components/ui/text';
import { CreatorAvatar } from '@/components/ui/avatar';
import { VideoClip } from '@/components/workout/video-clip';
import type { Creator } from '@/lib/types';

/** A coach's post as a social app shows it. */
export interface Post {
  video: string;
  creator: Creator;
}

/** Reels are 9:16. */
export const reelHeight = (w: number) => Math.round((w * 16) / 9 / 4) * 4;

/** Where the reel's side buttons sit (from its bottom-right corner), so taps can land on them. */
export const REEL_SIDE = { right: 12, bottom: 56, icon: 24, gap: 20 } as const;
/** Centre of the reel's n-th side button (0 = Share at the bottom, 1 = Comment, 2 = Heart), in reel coordinates. */
export function reelButton(w: number, n: 0 | 1 | 2) {
  const h = reelHeight(w);
  const { right, bottom, icon, gap } = REEL_SIDE;
  return { x: w - right - icon / 2, y: h - bottom - icon / 2 - n * (icon + gap) };
}

/** One post in the feed: the coach's video, with their name and caption over it. */
function PostView({ post, w, h, playing }: { post: Post; w: number; h: number; playing: boolean }) {
  return (
    <View style={{ width: w, height: h }}>
      <VideoClip uri={post.video} clip={null} paused={!playing} width={w} height={h} />
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']} locations={[0.55, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <View className="absolute bottom-4 left-3 gap-2" style={{ right: 48 }} pointerEvents="none">
        <View className="flex-row items-center gap-2">
          <CreatorAvatar creator={post.creator} size={24} className="border-0" />
          <AppText variant="caption" className="font-semibold text-white" numberOfLines={1}>
            {post.creator.handle}
          </AppText>
        </View>
        <View className="h-2 w-4/5 rounded-full bg-white/50" />
        <View className="h-2 w-1/2 rounded-full bg-white/30" />
      </View>
    </View>
  );
}

/**
 * A social video post, the thing the intro follows from the feed into the app.
 * `swipe` scrolls to the next post, `liked` fills the heart.
 */
export function Reel({ width, posts, playing, swipe, liked, style }: { width: number; posts: Post[]; playing: boolean; swipe?: SharedValue<number>; liked?: SharedValue<number>; style?: ViewStyle }) {
  const h = reelHeight(width);
  const feed = useAnimatedStyle(() => ({ transform: [{ translateY: -(swipe?.value ?? 0) * h }] }));
  const heart = useAnimatedStyle(() => {
    const p = liked?.value ?? 0;
    return { opacity: p, transform: [{ scale: interpolate(p, [0, 1], [0.8, 1]) }] };
  });
  const { right, bottom, gap } = REEL_SIDE;
  return (
    <View className="overflow-hidden rounded-[24px] bg-black" style={[{ width, height: h }, style]}>
      <Animated.View style={feed}>
        {posts.map((p) => (
          <PostView key={p.creator.handle} post={p} w={width} h={h} playing={playing} />
        ))}
      </Animated.View>
      <View className="absolute top-3 h-1 overflow-hidden rounded-full bg-white/25" style={{ left: 12, right: 12 }} pointerEvents="none">
        <View className="h-1 w-1/3 rounded-full bg-white" />
      </View>
      <View className="absolute items-center" style={{ right, bottom, gap }} pointerEvents="none">
        <View>
          <Icon icon={Heart} size={24} color="#FFFFFF" />
          <Animated.View style={[StyleSheet.absoluteFill, heart]}>
            <Icon icon={Heart} size={24} color="danger" />
          </Animated.View>
        </View>
        <Icon icon={Comment} size={24} color="#FFFFFF" />
        <Icon icon={Share} size={24} color="#FFFFFF" />
      </View>
    </View>
  );
}

/** A finger tap: a ring opening out from the point, over a soft dot. `light` for dark backgrounds. */
export function TapRipple({ p, x, y, light }: { p: SharedValue<number>; x: number; y: number; light?: boolean }) {
  const ring = useAnimatedStyle(() => ({
    opacity: p.value > 0 && p.value < 1 ? 1 - p.value : 0,
    transform: [{ scale: interpolate(p.value, [0, 1], [0.6, 1.5]) }],
  }));
  const dot = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.1, 0.5, 1], [0, 0.9, 0.6, 0]),
    transform: [{ scale: interpolate(p.value, [0, 0.15, 1], [1.1, 0.92, 1]) }],
  }));
  return (
    <View pointerEvents="none" className="absolute items-center justify-center" style={{ left: x - 24, top: y - 24, width: 48, height: 48 }}>
      <Animated.View className={cn('absolute size-12 rounded-full border-2', light ? 'border-white' : 'border-foreground/60')} style={ring} />
      <Animated.View className={cn('size-8 rounded-full', light ? 'bg-white/60' : 'bg-foreground/25')} style={dot} />
    </View>
  );
}

/**
 * Real app UI laid out at a phone's width (`dw` × `dh`) and scaled down to fit the stage, so screens
 * show exactly as the app draws them. Not interactive: it's a picture of the app.
 */
export function Fit({ w, h, dw, dh, pad = 0, children, max = 1 }: { w: number; h: number; dw: number; dh: number; pad?: number; children: ReactNode; max?: number }) {
  const k = Math.min(max, (w - pad * 2) / dw, (h - pad * 2) / dh);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: dw, height: dh, left: (w - dw) / 2, top: (h - dh) / 2, transform: [{ scale: k }] }}>
      {children}
    </View>
  );
}

/**
 * The stage every slide plays on (the "dark keynote" look, Nick 2026-12-12): the screen's own
 * background with a soft lift of light at the top, a hairline grid on a 24 pt module (every 4th line
 * a little stronger) and a quiet vignette. Drawn from the theme's tokens, so it is near-black in dark
 * mode and paper in light mode, in every palette. It never moves.
 */
export function KeynoteStage({ w, h }: { w: number; h: number }) {
  const bg = toHex(useColor('background'));
  const ink = toHex(useColor('foreground'));
  const M = 24;
  const cols = Math.ceil(w / M);
  const rows = Math.ceil(h / M);
  // The grid is centred on the stage, so its lines frame the middle the same way on every phone.
  const ox = (w - cols * M) / 2;
  const oy = (h - rows * M) / 2;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={w} height={h}>
        <Defs>
          <RadialGradient id="lift" cx="50%" cy="0%" rx="80%" ry="60%">
            <Stop offset="0" stopColor={ink} stopOpacity={0.07} />
            <Stop offset="1" stopColor={ink} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="vignette" cx="50%" cy="50%" rx="75%" ry="70%">
            <Stop offset="0.6" stopColor={bg} stopOpacity={0} />
            <Stop offset="1" stopColor={bg} stopOpacity={0.85} />
          </RadialGradient>
        </Defs>
        <Rect width={w} height={h} fill={bg} />
        <Rect width={w} height={h} fill="url(#lift)" />
        {Array.from({ length: cols + 1 }, (_, i) => (
          <Line key={`c${i}`} x1={ox + i * M} y1={0} x2={ox + i * M} y2={h} stroke={ink} strokeOpacity={i % 4 === 0 ? 0.09 : 0.045} strokeWidth={1} />
        ))}
        {Array.from({ length: rows + 1 }, (_, i) => (
          <Line key={`r${i}`} x1={0} y1={oy + i * M} x2={w} y2={oy + i * M} stroke={ink} strokeOpacity={i % 4 === 0 ? 0.09 : 0.045} strokeWidth={1} />
        ))}
        <Rect width={w} height={h} fill="url(#vignette)" />
      </Svg>
    </View>
  );
}

/**
 * A soft band of light that crosses an element once as it arrives (the reveal). Very faint (its
 * brightest point is under 20 % white) with no hard edge. Put it last inside the element, which
 * must clip (overflow hidden) to its own corners.
 */
export function Glint({ p, width }: { p: SharedValue<number>; width: number }) {
  const band = Math.max(120, width * 0.6);
  const a = useAnimatedStyle(() => ({
    opacity: p.value > 0 && p.value < 1 ? 1 : 0,
    transform: [{ translateX: interpolate(p.value, [0, 1], [-band, width + band * 0.2]) }, { skewX: '-16deg' }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: -40, bottom: -40, left: 0, width: band }, a]}>
      <LinearGradient
        colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}
