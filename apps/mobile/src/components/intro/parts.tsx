import { cn } from 'heroui-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { Comment, Heart, Running, Share, type AppIcon } from '@/components/ui/icons';
import { AppText } from '@/components/ui/text';
import { toHex, useColor } from '@/lib/theme';

/** A coach's post, as the reel shows it. Made-up coaches: the intro never shows a real person. */
export interface Post {
  handle: string;
  initials: string;
  /** Category token the clip is tinted with (`cat-*-ink`). */
  tint: string;
  /** Avatar fill (a `bg-cat-*` class) and its ink. */
  fill: string;
  ink: string;
}

export const POSTS: Post[] = [
  { handle: '@maya.moves', initials: 'MC', tint: 'cat-strength-ink', fill: 'bg-cat-hiit', ink: 'text-cat-hiit-ink' },
  { handle: '@theo.lifts', initials: 'TB', tint: 'cat-core-ink', fill: 'bg-cat-mobility', ink: 'text-cat-mobility-ink' },
];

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

/** One full-bleed clip inside the reel: a tinted backdrop and a moving figure. */
function Clip({ post, w, h, chrome }: { post: Post; w: number; h: number; chrome?: SharedValue<number> }) {
  const tint = toHex(useColor(post.tint));
  const ui = useAnimatedStyle(() => ({ opacity: 1 - (chrome?.value ?? 0) }));
  return (
    <View style={{ width: w, height: h }}>
      <LinearGradient colors={[tint, '#141418']} locations={[0, 0.9]} style={StyleSheet.absoluteFill} />
      <View className="flex-1 items-center justify-center" style={{ paddingBottom: h * 0.12 }}>
        <Icon icon={Running} size={Math.round((w * 0.44) / 4) * 4} color="#FFFFFF" />
      </View>
      {/* The post's coach and caption scroll with it; the buttons stay put, as video apps do. */}
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, top: 0 }, ui]} pointerEvents="none">
      <View className="absolute bottom-4 left-3 gap-2" style={{ right: 48 }}>
        <View className="flex-row items-center gap-2">
          <View className={cn('size-6 items-center justify-center rounded-full', post.fill)}>
            <AppText className={cn('font-semibold text-[8px] leading-[12px]', post.ink)}>{post.initials}</AppText>
          </View>
          <AppText variant="caption" className="font-semibold text-white" numberOfLines={1}>
            {post.handle}
          </AppText>
        </View>
        <View className="h-2 w-4/5 rounded-full bg-white/40" />
        <View className="h-2 w-1/2 rounded-full bg-white/25" />
      </View>
      </Animated.View>
    </View>
  );
}

/**
 * A social video post, the one thing the whole intro follows: found (slide 1), shared (2), turned
 * into a workout (3). `swipe` scrolls to the next post, `liked` fills the heart, `chrome` fades the
 * buttons and caption out (as the clip shrinks into a workout's picture).
 */
export function Reel({
  width,
  posts = POSTS,
  swipe,
  liked,
  chrome,
  style,
}: {
  width: number;
  posts?: Post[];
  swipe?: SharedValue<number>;
  liked?: SharedValue<number>;
  chrome?: SharedValue<number>;
  style?: ViewStyle;
}) {
  const h = reelHeight(width);
  const feed = useAnimatedStyle(() => ({ transform: [{ translateY: -(swipe?.value ?? 0) * h }] }));
  const ui = useAnimatedStyle(() => ({ opacity: 1 - (chrome?.value ?? 0) }));
  const heart = useAnimatedStyle(() => {
    const p = liked?.value ?? 0;
    return { opacity: Math.min(1, p * 3), transform: [{ scale: interpolate(p, [0, 1], [0.6, 1]) }] };
  });
  const { right, bottom, gap } = REEL_SIDE;
  return (
    <View className="overflow-hidden rounded-[24px]" style={[{ width, height: h, backgroundColor: '#141418' }, style]}>
      <Animated.View style={feed}>
        {posts.slice(0, swipe ? 2 : 1).map((p) => (
          <Clip key={p.handle} post={p} w={width} h={h} chrome={chrome} />
        ))}
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, ui]} pointerEvents="none">
        {/* Progress along the top, as video apps show. */}
        <View className="absolute inset-x-3 top-3 h-1 overflow-hidden rounded-full bg-white/25">
          <View className="h-1 w-1/3 rounded-full bg-white" />
        </View>
        <View className="absolute items-center" style={{ right, bottom, gap }}>
          <View>
            <Icon icon={Heart} size={24} color="#FFFFFF" />
            <Animated.View style={[StyleSheet.absoluteFill, heart]}>
              <Icon icon={Heart} size={24} color="danger" />
            </Animated.View>
          </View>
          <Icon icon={Comment} size={24} color="#FFFFFF" />
          <Icon icon={Share} size={24} color="#FFFFFF" />
        </View>
      </Animated.View>
    </View>
  );
}

/** A social app's mark on a white disc, with its name underneath. Monochrome, in our ink. */
export function PlatformBadge({ icon, label, p, drift, style }: { icon: AppIcon; label: string; p: SharedValue<number>; drift: SharedValue<number>; style: ViewStyle }) {
  const a = useAnimatedStyle(() => ({
    opacity: Math.min(1, p.value * 2),
    transform: [{ translateY: interpolate(p.value, [0, 1], [12, 0]) + drift.value * 4 }, { scale: interpolate(p.value, [0, 1], [0.6, 1]) }],
  }));
  return (
    <Animated.View className="absolute items-center gap-2" style={[style, a]}>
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
    transform: [{ scale: interpolate(p.value, [0, 1], [0.5, 1.6]) }],
  }));
  const dot = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.1, 0.5, 1], [0, 0.9, 0.6, 0]),
    transform: [{ scale: interpolate(p.value, [0, 0.15, 1], [1.2, 0.9, 1]) }],
  }));
  return (
    <View pointerEvents="none" className="absolute items-center justify-center" style={{ left: x - 24, top: y - 24, width: 48, height: 48 }}>
      <Animated.View className={cn('absolute size-12 rounded-full border-2', light ? 'border-white' : 'border-foreground/60')} style={ring} />
      <Animated.View className={cn('size-8 rounded-full', light ? 'bg-white/60' : 'bg-foreground/25')} style={dot} />
    </View>
  );
}
