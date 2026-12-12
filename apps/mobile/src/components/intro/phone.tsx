import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { ScopedTheme } from 'uniwind';
import { playerTheme } from '@/lib/palettes';
import { useStore } from '@/lib/store';

/**
 * The phone sizes the intro lays the app's real screens out at: an iPhone's screen in points
 * (393 × 852, iPhone 15 and 16) with its real safe-area insets, so every part lays out exactly as on a
 * device before the scene scales it as one picture. Nothing is squeezed to fit (Nick, 2026-12-04).
 * The intro no longer draws a phone around them (Nick, 2026-12-12): each slide shows only its subject.
 */
export const SCREEN_W = 393;
export const SCREEN_H = 852;
/** The status bar with the Dynamic Island, and the home indicator: the space the app's screens leave, as on the device. */
export const INSETS = { top: 59, bottom: 34, left: 0, right: 0 };
/** The screen's own corner radius on these iPhones. */
export const SCREEN_RADIUS = 56;

/**
 * One of the app's full screens on its own (the player), at its real size and insets, with the
 * screen's rounded corners but no phone around it.
 */
export function ScreenPanel({ children }: { children: ReactNode }) {
  return (
    <View className="overflow-hidden bg-background shadow-overlay" style={{ width: SCREEN_W, height: SCREEN_H, borderRadius: SCREEN_RADIUS, borderCurve: 'continuous' }}>
      <SafeAreaInsetsContext.Provider value={INSETS}>{children}</SafeAreaInsetsContext.Provider>
    </View>
  );
}

/**
 * The app's dark theme around a scene. The app always shows dark in the intro (Nick, 2026-12-04: one
 * look for every slide); only the stage around it follows the mode.
 */
export function DarkApp({ children }: { children: ReactNode }) {
  const palette = useStore((s) => s.settings.palette ?? 'default');
  return (
    <ScopedTheme theme={playerTheme(palette) as Parameters<typeof ScopedTheme>[0]['theme']}>
      <View className="flex-1">{children}</View>
    </ScopedTheme>
  );
}
