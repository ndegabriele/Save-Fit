import { cn } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Check } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';

/**
 * One thing to buy, picked like a radio button: a plan on the paywall or a pack on Get more workouts.
 * Selected = lime border and tick, like the theme picker.
 */
export function PriceOption({
  title,
  detail,
  price,
  was,
  note,
  badge,
  selected,
  onPress,
}: {
  title: string;
  /** Under the title: "30 workouts a month". */
  detail: string;
  /** "€14.99" */
  price: string;
  /** Struck-through regular price when there's an offer. */
  was?: string | null;
  /** Under the price: "first year", "€1.25/mo". */
  note?: string | null;
  /** Small lime pill on the top edge: "40% off first year". */
  badge?: string | null;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Tappable onPress={onPress} feedback="select" accessibilityLabel={`${title}, ${price}`} accessibilityState={{ selected }}>
      <View className={cn('flex-row items-center gap-4 rounded-[22px] border-2 bg-surface px-4 py-5', selected ? 'border-accent' : 'border-transparent shadow-surface')}>
        <View className={cn('size-6 items-center justify-center rounded-full', selected ? 'bg-accent' : 'border-2 border-border')}>
          {selected ? <Icon icon={Check} size={16} color="accent-foreground" /> : null}
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <AppText variant="headline">{title}</AppText>
          <AppText variant="label" className="text-muted">
            {detail}
          </AppText>
        </View>
        <View className="items-end">
          <View className="flex-row items-baseline gap-2">
            {was ? (
              <AppText variant="label" className="text-muted line-through">
                {was}
              </AppText>
            ) : null}
            <AppText variant="headline">{price}</AppText>
          </View>
          {note ? (
            <AppText variant="caption" className="text-muted">
              {note}
            </AppText>
          ) : null}
        </View>
      </View>
      {badge ? (
        <View className="absolute -top-3 right-4 rounded-full bg-accent px-3 py-1">
          <AppText variant="caption" className="font-semibold text-accent-foreground">
            {badge}
          </AppText>
        </View>
      ) : null}
    </Tappable>
  );
}
