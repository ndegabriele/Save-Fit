import { cn } from 'heroui-native';
import { StyleSheet, View } from 'react-native';
import { ActionButton } from './action-button';
import { Icon } from './icon';
import { Check } from './icons';
import { Sheet } from './sheet';
import { Tappable } from './tappable';
import { AppText } from './text';

export type OptionGroup<T extends string> = {
  /** Small caps heading over the group ("Part", "Timing"). */
  title: string;
  value: T | null;
  options: readonly { value: T; label: string; /** One short line under the label. */ detail?: string }[];
  onChange: (v: T) => void;
};

/**
 * Pick-one lists in a bottom sheet, grouped iOS Settings style: one rounded surface per group,
 * a lime tick on the chosen row. Picks apply at once and the sheet stays open, so every group can
 * be set in one visit; Done (or the backdrop) closes it. Used where a row of pills grew too long
 * (Edit workout's type & level, and each part's kind & timing).
 */
export function OptionSheet<A extends string, B extends string = A>({
  isOpen,
  onClose,
  title,
  groups,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  groups: readonly (OptionGroup<A> | OptionGroup<B>)[];
}) {
  return (
    <Sheet isOpen={isOpen} onClose={onClose} title={title} heightRatio={0.8} footer={<ActionButton label="Done" size="lg" onPress={onClose} />}>
      <View className="gap-6">
        {groups.map((g) => (
          <View key={g.title} className="gap-2">
            <AppText variant="overline" className="px-4 text-muted">
              {g.title}
            </AppText>
            <View className="overflow-hidden rounded-[22px] bg-surface-secondary" style={{ borderCurve: 'continuous' }}>
              {g.options.map((o, i) => {
                const selected = o.value === g.value;
                return (
                  <View key={o.value}>
                    {i > 0 ? <View className="ml-4 bg-separator" style={{ height: StyleSheet.hairlineWidth }} /> : null}
                    <Tappable
                      onPress={() => (g.onChange as (v: string) => void)(o.value)}
                      scale={1}
                      highlight
                      feedback="select"
                      accessibilityState={{ selected }}
                      accessibilityLabel={o.detail ? `${o.label}. ${o.detail}` : o.label}
                    >
                      <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-3">
                        <View className="min-w-0 flex-1 gap-1">
                          <AppText variant="body" numberOfLines={1}>
                            {o.label}
                          </AppText>
                          {o.detail ? (
                            <AppText variant="label" className="text-muted" numberOfLines={2}>
                              {o.detail}
                            </AppText>
                          ) : null}
                        </View>
                        <View className={cn('size-6 items-center justify-center rounded-full', selected ? 'bg-accent' : 'border-2 border-muted')}>
                          {selected ? <Icon icon={Check} size={16} color="accent-foreground" /> : null}
                        </View>
                      </View>
                    </Tappable>
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </View>
    </Sheet>
  );
}
