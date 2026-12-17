import { cn } from 'heroui-native';
import { PersonSimple } from '@/components/ui/icons';
import { EquipmentIcon } from '@/components/ui/equipment-icon';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { AppText } from '@/components/ui/text';
import { uniqueEquipment } from '@/lib/equipment';
/**
 * The one equipment tag used everywhere: the equipment's own icon (equipment-icons.ts), a short label, on the theme's soft secondary colour (violet, blue or clay; Nick, 2026-12-01). "md" is for the workout page.
 * `muted` is the grey "No equipment" tag. Load and grip details live in "How to do it".
 */
export function EquipmentTag({ label, size = 'sm', muted }: { label: string; size?: 'sm' | 'md'; muted?: boolean }) {
  const md = size === 'md';
  return (
    <View
      className={cn('flex-row items-center self-start rounded-full', muted ? 'bg-default' : 'bg-violet-soft', md ? 'h-10 gap-2 px-4' : 'h-7 gap-1 px-3')}
      accessibilityLabel={`Equipment: ${label}`}
    >
      {muted ? <Icon icon={PersonSimple} size={md ? 16 : 12} color="muted" /> : <EquipmentIcon name={label} size={md ? 16 : 12} />}
      <AppText variant="label" numberOfLines={1} className={cn(md ? undefined : 'text-[12px] leading-[16px]', muted && 'text-muted')}>
        {label}
      </AppText>
    </View>
  );
}

/** A move or workout with no equipment says so, so the tag row is never just missing. */
export function EquipmentTags({ items: raw, className, max, size }: { items: string[]; className?: string; max?: number; size?: 'sm' | 'md' }) {
  // Workouts saved before names were tidied can hold "Kettlebell" and "Kettlebells": show one tag.
  const items = uniqueEquipment(raw);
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
