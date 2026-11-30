import { grid } from '@/lib/grid';
import { Image } from 'expo-image';
import { cn } from 'heroui-native';
import { Dumbbell, Flame, Heart, Layers, Sparkles, Zap, type AppIcon } from '@/components/ui/icons';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { mediaUrl } from '@/lib/api';
import { CATEGORY_BG } from '@/lib/theme';
import type { Category, Workout } from '@/lib/types';

export const CAT_ICON: Record<Category, AppIcon> = {
  strength: Dumbbell,
  hiit: Flame,
  cardio: Heart,
  mobility: Sparkles,
  core: Zap,
  mixed: Layers,
};

/** The workout's picture: its own, else the first part that has one (merged workouts). */
export function workoutThumbnail(w: Pick<Workout, 'source' | 'blocks'>): string | null {
  return w.source?.thumbnailUrl ?? w.blocks.find((b) => b.source?.thumbnailUrl)?.source?.thumbnailUrl ?? null;
}

/** The workout's video, the same way round. */
export function workoutVideo(w: Pick<Workout, 'source' | 'blocks'>): string | null {
  return w.source?.videoUrl ?? w.blocks.find((b) => b.source?.videoUrl)?.source?.videoUrl ?? null;
}

/**
 * Rounded-square thumbnail, the one used everywhere a workout is listed small; falls back to
 * the category's glyph. `tinted`: the fallback sits on the category colour (on plain surfaces);
 * otherwise on a soft veil (on a tile that's already the category colour).
 */
export function Thumb({ uri, category, size = 96, className, tinted }: { uri?: string | null; category: Category; size?: number; className?: string; tinted?: boolean }) {
  const src = mediaUrl(uri);
  return (
    <View
      className={cn('overflow-hidden', size <= 64 ? 'rounded-2xl' : 'rounded-[24px]', tinted ? CATEGORY_BG[category] : 'bg-veil', className)}
      style={{ width: size, height: size }}
    >
      {src ? (
        <Image source={{ uri: src }} style={{ width: size, height: size }} contentFit="cover" transition={160} />
      ) : (
        <View className="flex-1 items-center justify-center">
          <Icon icon={CAT_ICON[category]} size={grid(size * 0.36)} color={`cat-${category}-ink`} />
        </View>
      )}
    </View>
  );
}
