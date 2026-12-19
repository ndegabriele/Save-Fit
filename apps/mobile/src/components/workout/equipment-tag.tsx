import type { ReactNode } from 'react';
import { cn } from 'heroui-native';
import { EquipmentIcon } from '@/components/ui/equipment-icon';
import { Glass } from '@/components/ui/glass';
import { View } from 'react-native';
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
      <EquipmentIcon name={muted ? 'No equipment' : label} size={md ? 16 : 12} color={muted ? 'muted' : 'violet'} />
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

/** One round chip: frosted glass over a picture, the tags' soft violet on a plain surface. */
function Chip({ onMedia, children }: { onMedia?: boolean; children: ReactNode }) {
  const shape = 'size-8 items-center justify-center rounded-full';
  return onMedia ? <Glass className={shape}>{children}</Glass> : <View className={cn(shape, 'bg-violet-soft')}>{children}</View>;
}

/**
 * Icons only, in small round chips: the workout's equipment at a glance on a home card.
 * `onMedia`: frosted glass with white icons, for use over a picture. No equipment shows its own icon.
 */
export function EquipmentIcons({ items: raw, onMedia, max = 3 }: { items: string[]; onMedia?: boolean; max?: number }) {
  const items = uniqueEquipment(raw);
  const shown = items.slice(0, max);
  return (
    <View className="flex-row gap-1.5" accessible accessibilityLabel={items.length ? `Equipment: ${items.join(', ')}` : 'No equipment'}>
      {!items.length ? (
        <Chip onMedia={onMedia}>
          <EquipmentIcon name="No equipment" size={16} color={onMedia ? '#FFFFFF' : 'muted'} />
        </Chip>
      ) : null}
      {shown.map((t) => (
        <Chip key={t} onMedia={onMedia}>
          <EquipmentIcon name={t} size={16} color={onMedia ? '#FFFFFF' : 'violet'} />
        </Chip>
      ))}
      {items.length > max ? (
        <Chip onMedia={onMedia}>
          <AppText variant="label" className={cn('text-[12px] leading-[16px]', onMedia && 'text-white')}>
            +{items.length - max}
          </AppText>
        </Chip>
      ) : null}
    </View>
  );
}
