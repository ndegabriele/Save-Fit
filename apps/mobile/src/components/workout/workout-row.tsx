import { cn } from 'heroui-native';
import { Image } from 'expo-image';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Dumbbell, Heart, Play } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { mediaUrl } from '@/lib/api';
import { CATEGORY_LABEL, creatorLine } from '@/lib/format';
import { workoutMinutes } from '@/lib/sequence';
import { CATEGORY_BG } from '@/lib/theme';
import type { Workout } from '@/lib/types';
import { WorkoutCard, type WorkoutCardProps } from './workout-card';

/**
 * Home's compact list: one 80 px row per workout (thumbnail, title, type · minutes · coach, play),
 * so a long library can be scanned at a glance. Imports in progress or failed keep their full card,
 * since they carry their own status and retry.
 */
export function WorkoutRow(props: WorkoutCardProps) {
  const { workout, onPress, onPlay } = props;
  if (workout.status !== 'ready') return <WorkoutCard {...props} />;

  const thumb = mediaUrl(workout.source?.thumbnailUrl ?? workout.blocks.find((b) => b.source?.thumbnailUrl)?.source?.thumbnailUrl);
  const coach = workout.creators.length ? creatorLine(workout.creators) : null;
  const meta = [CATEGORY_LABEL[workout.category], `${workoutMinutes(workout)} min`, coach].filter(Boolean).join(' · ');

  return (
    // Play sits beside the tappable area, not inside it (a button can't hold another button).
    <View className="h-20 flex-row items-center gap-3 rounded-[24px] bg-surface pr-3 shadow-surface">
      <Tappable onPress={onPress} accessibilityLabel={`${workout.title}${coach ? ` by ${coach}` : ''}`} scale={0.98} className="flex-1">
        <View className="h-20 flex-row items-center gap-3 p-2">
          <View className={cn('size-16 items-center justify-center overflow-hidden rounded-2xl', CATEGORY_BG[workout.category])}>
            {thumb ? (
              <Image source={{ uri: thumb }} style={{ width: 64, height: 64 }} contentFit="cover" transition={150} />
            ) : (
              <Icon icon={Dumbbell} size={24} />
            )}
          </View>
          <View className="min-w-0 flex-1 gap-1">
            <View className="flex-row items-center gap-1">
              <AppText variant="headline" numberOfLines={1} className="shrink">
                {workout.title}
              </AppText>
              {workout.favorite ? <Icon icon={Heart} size={16} color="danger" /> : null}
            </View>
            <AppText variant="caption" numberOfLines={1} className="text-[14px] leading-[20px]">
              {meta}
            </AppText>
          </View>
        </View>
      </Tappable>
      {onPlay ? <RoundButton icon={Play} label={`Start ${workout.title}`} tone="accent" size={44} onPress={onPlay} /> : null}
    </View>
  );
}
