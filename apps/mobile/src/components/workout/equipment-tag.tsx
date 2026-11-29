import { cn } from 'heroui-native';
import { Dumbbell } from '@/components/ui/icons';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { AppText } from '@/components/ui/text';
import type { Exercise } from '@/lib/types';

/** What a move needs, as plain equipment ("Kettlebell"). Load and grip details live in "How to do it". */
export function exerciseEquipment(e: Pick<Exercise, 'equipment'>): string[] {
  return e.equipment;
}

/** The one equipment tag used everywhere: a dumbbell, a short label, on a soft lime tint. "md" is for the workout page. */
/** `muted` is the grey "No equipment" tag. */
export function EquipmentTag({ label, size = 'sm', muted }: { label: string; size?: 'sm' | 'md'; muted?: boolean }) {
  const md = size === 'md';
  return (
    <View
      className={cn('flex-row items-center self-start rounded-full', muted ? 'bg-default' : 'bg-accent/20', md ? 'h-10 gap-2 px-4' : 'h-7 gap-1 px-3')}
      accessibilityLabel={`Equipment: ${label}`}
    >
      <Icon icon={Dumbbell} size={md ? 16 : 12} color={muted ? 'muted' : 'foreground'} />
      <AppText variant="label" numberOfLines={1} className={cn(md ? undefined : 'text-[12px] leading-[16px]', muted && 'text-muted')}>
        {label}
      </AppText>
    </View>
  );
}

/** A move or workout with no equipment says so, so the tag row is never just missing. */
export function EquipmentTags({ items, className, max, size }: { items: string[]; className?: string; max?: number; size?: 'sm' | 'md' }) {
  if (!items.length)
    return (
      <View className={cn('flex-row', className)}>
        <EquipmentTag label="No equipment" size={size} muted />
      </View>
    );
  const shown = max ? items.slice(0, max) : items;
  return (
    <View className={cn('flex-row flex-wrap gap-2', className)}>
      {shown.map((t) => (
        <EquipmentTag key={t} label={t} size={size} />
      ))}
      {max && items.length > max ? <EquipmentTag label={`+${items.length - max}`} size={size} /> : null}
    </View>
  );
}
