import { cn } from 'heroui-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { Comment, Heart, Share, type AppIcon } from '@/components/ui/icons';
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

/** A social app's mark on a white disc, with its name underneath. Monochrome, in our ink. Decoration: it fades, barely moves. */
export function PlatformBadge({ icon, label, p, style }: { icon: AppIcon; label: string; p: SharedValue<number>; style: ViewStyle }) {
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 8 }] }));
  return (
    <Animated.View className="absolute items-center gap-2" style={[{ width: 72 }, style, a]}>
      <View className="size-14 items-center justify-center rounded-full bg-surface shadow-overlay">
        <Icon icon={icon} size={28} color="foreground" />
      </View>
      <View className="rounded-full bg-veil px-2 py-1">
        <AppText variant="caption" className="font-semibold text-foreground">
          {label}
        </AppText>
      </View>
    </Animated.View>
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
