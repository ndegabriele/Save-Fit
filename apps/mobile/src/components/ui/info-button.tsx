import { cn } from 'heroui-native';
import { View } from 'react-native';
import { Icon } from './icon';
import { ChevronRight } from './icons';
import type { AppIcon } from './icons';
import { Tappable } from './tappable';
import { AppText } from './text';

type Tone = 'violet' | 'warning';

/** A full-width row that opens a bottom sheet of tips (Coach tips, Worth a quick check, tips on Save a workout). */
export function InfoButton({ icon, tone, label, count, onPress }: { icon: AppIcon; tone: Tone; label: string; count?: number; onPress: () => void }) {
  return (
    <Tappable onPress={onPress} accessibilityLabel={label}>
      <View className={cn('h-16 flex-row items-center gap-3 rounded-[22px] px-4', tone === 'violet' ? 'bg-violet-soft' : 'bg-warning-soft')}>
        <Icon icon={icon} size={20} color={tone} />
        <AppText variant="headline" className="flex-1">
          {label}
        </AppText>
        {count != null ? (
          <AppText variant="label" className="text-muted">
            {count}
          </AppText>
        ) : null}
        <Icon icon={ChevronRight} size={20} color="muted" />
      </View>
    </Tappable>
  );
}

/** The tips inside that sheet: one dot in the row's colour per line. */
export function BulletList({ items, tone }: { items: string[]; tone: Tone }) {
  return (
    <View className="gap-3">
      {items.map((t) => (
        <View key={t} className="flex-row gap-3">
          <View className={cn('mt-2 size-2 rounded-full', tone === 'warning' ? 'bg-warning' : 'bg-violet')} />
          <AppText variant="body" className="flex-1">
            {t}
          </AppText>
        </View>
      ))}
    </View>
  );
}
