import { cn } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from './icon';
import type { AppIcon } from './icons';
import { Tappable } from './tappable';
import { AppText } from './text';

/** One row in an actions sheet (the "…" menus): icon and label, red when it destroys something. */
export function ActionRow({ icon, label, onPress, danger, disabled }: { icon: AppIcon; label: string; onPress: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <Tappable onPress={onPress} accessibilityLabel={label} disabled={disabled}>
      <View className={cn('h-14 flex-row items-center gap-3 rounded-2xl px-4', danger ? 'bg-danger-soft' : 'bg-default', disabled && 'opacity-40')}>
        <Icon icon={icon} size={20} color={danger ? 'danger' : 'foreground'} />
        <AppText variant="headline" className={danger ? 'text-danger' : undefined}>
          {label}
        </AppText>
      </View>
    </Tappable>
  );
}
