import { LinearGradient } from 'expo-linear-gradient';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { House, Plus, Settings2 } from '@/components/ui/icons';
import { Tappable } from '@/components/ui/tappable';
import { AppText } from '@/components/ui/text';
import { toHex, useColor } from '@/lib/theme';

export type TabName = 'index' | 'settings';

/**
 * Floating pill navigation (from the reference shots): round Home and
 * Settings buttons with a big "Save workout" action in the middle.
 */
export function FloatingTabBar({ current, onTab, onSave }: { current: string | undefined; onTab: (name: TabName) => void; onSave: () => void }) {
  const insets = useSafeAreaInsets();
  const bg = toHex(useColor('background'));

  const tab = (name: TabName, icon: typeof House, label: string) => {
    const active = current === name;
    return (
      // Both round buttons are always inverted (light on dark, dark on light), so they pair as one set.
      <Tappable onPress={() => onTab(name)} feedback="select" accessibilityLabel={label} accessibilityState={{ selected: active }}>
        <View className="size-14 items-center justify-center rounded-full bg-foreground">
          <Icon icon={icon} size={24} color="background" />
        </View>
      </Tappable>
    );
  };

  return (
    <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0 flex-row items-center justify-between px-6 pt-12" style={{ paddingBottom: Math.max(insets.bottom, 12) + 4 }}>
      {/* Content fades out before it reaches the bar instead of colliding with the buttons. */}
      <LinearGradient pointerEvents="none" colors={[`${bg}00`, `${bg}E6`, bg]} locations={[0, 0.5, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      {tab('index', House, 'Workouts')}
      <Tappable onPress={onSave} feedback="firm" accessibilityLabel="Save a workout">
        <View className="h-14 flex-row items-center gap-2 rounded-full bg-accent px-6 shadow-overlay">
          <Icon icon={Plus} size={24} color="accent-foreground" strokeWidth={2.6} />
          <AppText variant="headline" className="text-accent-foreground">
            Save workout
          </AppText>
        </View>
      </Tappable>
      {tab('settings', Settings2, 'Settings')}
    </View>
  );
}
