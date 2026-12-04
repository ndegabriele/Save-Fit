import type { ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { ScopedTheme } from 'uniwind';
import { AppText } from '@/components/ui/text';
import { playerTheme } from '@/lib/palettes';
import { useStore } from '@/lib/store';
import { Fit } from './parts';

/** The phone the intro shows the app in: laid out at a real phone's width, then scaled to the stage. */
/** An iPhone's width in points, so every screen lays out exactly as on a device; 9:16 tall. */
export const PHONE = { w: 393 + 16, h: 700 + 16, bezel: 8, radius: 56 } as const;
export const SCREEN_W = PHONE.w - PHONE.bezel * 2;
export const SCREEN_H = PHONE.h - PHONE.bezel * 2;
/** The status bar and home indicator space the app's screens leave, as on an iPhone. */
const INSETS = { top: 48, bottom: 20, left: 0, right: 0 };

/**
 * A phone with the app's real screens inside. The screens get the phone's own safe-area insets,
 * so headers and bottom bars sit exactly as they do on a device. The app is always shown in its
 * dark theme (Nick, 2026-12-04: one look for every slide); only the stage around it follows the mode.
 * `p` (0→1) brings the phone in: a fade and a short rise.
 */
export function Phone({ w, h, p, children }: { w: number; h: number; p?: SharedValue<number>; children: ReactNode }) {
  const palette = useStore((s) => s.settings.palette ?? 'default');
  const inA = useAnimatedStyle(() => {
    const v = p ? p.value : 1;
    return { flex: 1, opacity: v, transform: [{ translateY: interpolate(v, [0, 1], [24, 0]) }] };
  });
  const screen = (
    <View className="flex-1 overflow-hidden bg-background" style={{ borderRadius: PHONE.radius - PHONE.bezel, borderCurve: 'continuous' }}>
      <SafeAreaInsetsContext.Provider value={INSETS}>{children}</SafeAreaInsetsContext.Provider>
      <StatusBar />
    </View>
  );
  return (
    <Fit w={w} h={h} pad={16} dw={PHONE.w} dh={PHONE.h}>
      <Animated.View style={inA}>
        <View className="flex-1 shadow-overlay" style={{ padding: PHONE.bezel, borderRadius: PHONE.radius, borderCurve: 'continuous', backgroundColor: '#101012' }}>
          <ScopedTheme theme={playerTheme(palette) as Parameters<typeof ScopedTheme>[0]['theme']}>{screen}</ScopedTheme>
        </View>
      </Animated.View>
    </Fit>
  );
}

/** Time, the camera island and a battery, in the screen's ink. */
function StatusBar() {
  return (
    <View pointerEvents="none" className="absolute inset-x-0 top-0 h-12 flex-row items-center justify-between px-7">
      <AppText variant="headline" className="w-16 text-[15px] leading-[20px]">
        9:41
      </AppText>
      <View className="h-8 w-28 rounded-full bg-black" />
      <View className="w-16 flex-row items-center justify-end">
        <View className="h-3 w-6 rounded-[4px] bg-foreground" />
      </View>
    </View>
  );
}

/**
 * A screen presented as a sheet (Save a workout, Merge): it rises from the bottom while the screen
 * under it steps back, as iOS shows a modal. `p` 0→1 presents it.
 */
export function PageSheet({ p, under, children }: { p: SharedValue<number>; under: ReactNode; children: ReactNode }) {
  const underA = useAnimatedStyle(() => ({
    borderRadius: interpolate(p.value, [0, 1], [0, 28]),
    transform: [{ translateY: interpolate(p.value, [0, 1], [0, 12]) }, { scale: interpolate(p.value, [0, 1], [1, 0.93]) }],
  }));
  const dimA = useAnimatedStyle(() => ({ opacity: p.value * 0.35 }));
  const sheetA = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(p.value, [0, 1], [SCREEN_H, 0]) }] }));
  return (
    <View className="flex-1 bg-black">
      <Animated.View className="flex-1 overflow-hidden" style={underA}>
        {under}
      </Animated.View>
      <Animated.View pointerEvents="none" className="absolute inset-0 bg-black" style={dimA} />
      <Animated.View className="absolute inset-x-0 bottom-0 overflow-hidden rounded-t-[28px] bg-background" style={[{ top: INSETS.top + 10 }, sheetA]}>
        <SafeAreaInsetsContext.Provider value={{ ...INSETS, top: 0 }}>{children}</SafeAreaInsetsContext.Provider>
      </Animated.View>
    </View>
  );
}

/**
 * A screen pushed on top of another (tapping a workout): it slides in from the right while the one
 * under it moves a little left and dims, as iOS pushes a screen. `p` 0→1 pushes it.
 */
export function Push({ p, under, children }: { p: SharedValue<number>; under: ReactNode; children: ReactNode }) {
  const underA = useAnimatedStyle(() => ({ transform: [{ translateX: -p.value * SCREEN_W * 0.3 }] }));
  const dimA = useAnimatedStyle(() => ({ opacity: p.value * 0.12 }));
  const topA = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - p.value) * SCREEN_W }] }));
  return (
    <View className="flex-1">
      <Animated.View className="flex-1" style={underA}>
        {under}
      </Animated.View>
      <Animated.View pointerEvents="none" className="absolute inset-0 bg-black" style={dimA} />
      <Animated.View className="absolute inset-0 bg-background shadow-overlay" style={topA}>
        {children}
      </Animated.View>
    </View>
  );
}

/** The app's dark theme for a scene that isn't in a phone (the closing card), so every slide shows the same look. */
export function DarkApp({ children }: { children: ReactNode }) {
  const palette = useStore((s) => s.settings.palette ?? 'default');
  return (
    <ScopedTheme theme={playerTheme(palette) as Parameters<typeof ScopedTheme>[0]['theme']}>
      <View className="flex-1">{children}</View>
    </ScopedTheme>
  );
}
