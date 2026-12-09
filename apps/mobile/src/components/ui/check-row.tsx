import { cn } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from './icon';
import { Check } from './icons';
import { Tappable } from './tappable';
import { AppText } from './text';

/**
 * One row of a multi-select list: an optional leading icon, the label, and a tick box on the right.
 * The whole row toggles. Rows sit in a card and draw the hairline between themselves (`first` skips it).
 */
export function CheckRow({ label, checked, onToggle, leading, first }: { label: string; checked: boolean; onToggle: () => void; leading?: ReactNode; first?: boolean }) {
  return (
    <Tappable onPress={onToggle} feedback="select" scale={0.99} accessibilityState={{ checked }} accessibilityLabel={label}>
      <View className={cn('min-h-14 flex-row items-center gap-3 px-4', !first && 'border-t border-border')}>
        {leading}
        <AppText variant="body" numberOfLines={1} className="flex-1">
          {label}
        </AppText>
        <View className={cn('size-6 items-center justify-center rounded-[8px]', checked ? 'bg-accent' : 'border-2 border-muted')}>
          {checked ? <Icon icon={Check} size={16} color="accent-foreground" /> : null}
        </View>
      </View>
    </Tappable>
  );
}
