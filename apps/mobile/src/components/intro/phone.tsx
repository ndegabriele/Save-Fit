import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';
import { ScopedTheme } from 'uniwind';
import { playerTheme } from '@/lib/palettes';
import { useStore } from '@/lib/store';
import { Fit } from './parts';

/**
 * The phone the intro shows the app in: an iPhone's screen at its real size in points (393 × 852,
 * iPhone 15 and 16), so every screen lays out exactly as it does on a device, then scaled down to
 * the stage as one picture. Nothing is squeezed to fit (Nick, 2026-12-04).
 */
export const SCREEN_W = 393;
export const SCREEN_H = 852;
const BEZEL = 12;
/** The screen's own corner radius on these iPhones. */
const SCREEN_RADIUS = 55;
export const PHONE = { w: SCREEN_W + BEZEL * 2, h: SCREEN_H + BEZEL * 2, bezel: BEZEL, radius: SCREEN_RADIUS + BEZEL } as const;
/** The status bar with the Dynamic Island, and the home indicator: the space the app's screens leave, as on the device. */
export const INSETS = { top: 59, bottom: 34, left: 0, right: 0 };
const ISLAND = { w: 126, h: 37, top: 11 };
const HOME_BAR = { w: 136, h: 5, bottom: 8 };
/** Status bar glyphs, in points (as iOS draws them on these phones). */
const GLYPH = { signal: [18, 12], wifi: [16, 12], battery: [27, 13], bar: 3 } as const;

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
    <View className="flex-1 overflow-hidden bg-background" style={{ borderRadius: SCREEN_RADIUS, borderCurve: 'continuous' }}>
      <SafeAreaInsetsContext.Provider value={INSETS}>{children}</SafeAreaInsetsContext.Provider>
      <StatusBar />
      <View pointerEvents="none" className="absolute self-center rounded-full bg-foreground" style={{ width: HOME_BAR.w, height: HOME_BAR.h, bottom: HOME_BAR.bottom }} />
    </View>
  );
  return (
    <Fit w={w} h={h} pad={12} dw={PHONE.w} dh={PHONE.h}>
      <Animated.View style={inA}>
        <View className="flex-1 shadow-overlay" style={{ padding: PHONE.bezel, borderRadius: PHONE.radius, borderCurve: 'continuous', backgroundColor: '#101012' }}>
          <ScopedTheme theme={playerTheme(palette) as Parameters<typeof ScopedTheme>[0]['theme']}>{screen}</ScopedTheme>
        </View>
      </Animated.View>
    </Fit>
  );
}

/** The iPhone's status bar: the time, the Dynamic Island, then signal, Wi-Fi and battery. Always light, on the dark app. */
function StatusBar() {
  const ink = '#FFFFFF';
  return (
    <View pointerEvents="none" className="absolute inset-x-0 top-0 flex-row items-start" style={{ height: INSETS.top }}>
      <View className="flex-1 items-center justify-center" style={{ height: ISLAND.h, marginTop: ISLAND.top }}>
        <Text allowFontScaling={false} style={{ color: ink, fontSize: 17, fontWeight: '600', letterSpacing: -0.4 }}>
          9:41
        </Text>
      </View>
      <View className="bg-black" style={{ width: ISLAND.w, height: ISLAND.h, marginTop: ISLAND.top, borderRadius: ISLAND.h / 2 }} />
      <View className="flex-1 flex-row items-center justify-center gap-2" style={{ height: ISLAND.h, marginTop: ISLAND.top }}>
        <Svg width={GLYPH.signal[0]} height={GLYPH.signal[1]} viewBox="0 0 18 12">
          {[4, 6.5, 9, 11.5].map((bh, i) => (
            <Rect key={bh} x={i * 5} y={12 - bh} width={GLYPH.bar} height={bh} rx={1} fill={ink} />
          ))}
        </Svg>
        <Svg width={GLYPH.wifi[0]} height={GLYPH.wifi[1]} viewBox="0 0 16 12">
          <Path d="M8 11.4 5.9 9.3a3 3 0 0 1 4.2 0Z" fill={ink} />
          <Path d="M3.8 7.2a6 6 0 0 1 8.4 0" stroke={ink} strokeWidth={1.9} strokeLinecap="round" fill="none" />
          <Path d="M1.3 4.6a9.5 9.5 0 0 1 13.4 0" stroke={ink} strokeWidth={1.9} strokeLinecap="round" fill="none" />
        </Svg>
        <Svg width={GLYPH.battery[0]} height={GLYPH.battery[1]} viewBox="0 0 27 13">
          <Path d="M4.3.5h15.4a3.8 3.8 0 0 1 3.8 3.8v4.4a3.8 3.8 0 0 1-3.8 3.8H4.3A3.8 3.8 0 0 1 .5 8.7V4.3A3.8 3.8 0 0 1 4.3.5Z" stroke={ink} strokeOpacity={0.4} fill="none" />
          <Path d="M4.4 2h15.2A2.4 2.4 0 0 1 22 4.4v4.2a2.4 2.4 0 0 1-2.4 2.4H4.4A2.4 2.4 0 0 1 2 8.6V4.4A2.4 2.4 0 0 1 4.4 2Z" fill={ink} />
          <Path d="M25 4.5v4a2.2 2.2 0 0 0 0-4Z" fill={ink} fillOpacity={0.45} />
        </Svg>
      </View>
    </View>
  );
}

/**
 * A screen presented as a sheet (Save a workout, Merge): it rises from the bottom while the screen
 * under it steps back, as iOS shows a modal. `p` 0→1 presents it.
 */
export const SHEET_TOP = INSETS.top + 8;
export function PageSheet({ p, under, children }: { p: SharedValue<number>; under: ReactNode; children: ReactNode }) {
  const underA = useAnimatedStyle(() => ({
    borderRadius: interpolate(p.value, [0, 1], [SCREEN_RADIUS, 16]),
    transform: [{ translateY: interpolate(p.value, [0, 1], [0, 8]) }, { scale: interpolate(p.value, [0, 1], [1, 0.92]) }],
  }));
  const dimA = useAnimatedStyle(() => ({ opacity: p.value * 0.35 }));
  const sheetA = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(p.value, [0, 1], [SCREEN_H, 0]) }] }));
  return (
    <View className="flex-1 bg-black">
      <Animated.View className="flex-1 overflow-hidden" style={underA}>
        {under}
      </Animated.View>
      <Animated.View pointerEvents="none" className="absolute inset-0 bg-black" style={dimA} />
      <Animated.View className="absolute inset-x-0 bottom-0 overflow-hidden rounded-t-[12px] bg-background" style={[{ top: SHEET_TOP }, sheetA]}>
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
  // Once the new screen is all the way in, the one under it is hidden (as iOS does), not just covered.
  const underA = useAnimatedStyle(() => ({ opacity: p.value >= 1 ? 0 : 1, transform: [{ translateX: -p.value * SCREEN_W * 0.3 }] }));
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
