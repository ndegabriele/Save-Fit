import * as ScreenOrientation from 'expo-screen-orientation';
import { BricolageGrotesque_600SemiBold } from '@expo-google-fonts/bricolage-grotesque/600SemiBold';
import { BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque/800ExtraBold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { ShareIntentProvider } from 'expo-share-intent';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { HeroUINativeProvider } from 'heroui-native';
import { useEffect } from 'react';
import { endStaleLiveActivity } from '@/lib/live-activity';
import { Alert, Dimensions, Platform, StyleSheet, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Uniwind } from 'uniwind';
import '../../global.css';
import { prepareAudioSession, preloadAudio } from '@/lib/feedback';
import { AccountSync } from '@/lib/account-sync';
import { CloudSync } from '@/lib/cloud-sync';
import { ImportRunner } from '@/lib/import-runner';
import { StreamResolver } from '@/components/workout/stream-resolver';
import { StreamImportHost } from '@/components/import/stream-import-host';
import { IS_EXPO_GO, ShareIntentHandler } from '@/lib/share-intent';
import { resolveTheme } from '@/lib/palettes';
import { setWritesBlocked } from '@/lib/persist';
import { useStore } from '@/lib/store';

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 250, fade: true });

/** The theme the app should show now, from the chosen palette, mode and the device's scheme. */
function useAppTheme() {
  const scheme = useColorScheme();
  const theme = useStore((s) => s.settings.theme);
  const palette = useStore((s) => s.settings.palette ?? 'default');
  return resolveTheme(palette, theme, scheme);
}

function ThemeSync() {
  const { name } = useAppTheme();
  useEffect(() => {
    Uniwind.setTheme(name as Parameters<typeof Uniwind.setTheme>[0]);
  }, [name]);
  return null;
}

export default function RootLayout() {
  // Fetch the workout sounds early so the first countdown starts on time, but after the first
  // screen is up: a dozen audio players don't need to compete with launch (the player loads them too).
  useEffect(() => {
    // The audio session itself is set straight away, before any video starts: switching it while a
    // tile video plays can pause that video on iOS.
    prepareAudioSession();
    const t = setTimeout(preloadAudio, 1500);
    return () => clearTimeout(t);
  }, []);
  // A workout's Live Activity left on the Lock Screen when the app was quit mid-workout.
  useEffect(() => endStaleLiveActivity(), []);

  const [fontsReady, fontError] = useFonts({
    'Inter-Regular': Inter_400Regular,
    'Inter-Medium': Inter_500Medium,
    'Inter-SemiBold': Inter_600SemiBold,
    'Inter-Bold': Inter_700Bold,
    'Bricolage-SemiBold': BricolageGrotesque_600SemiBold,
    'Bricolage-ExtraBold': BricolageGrotesque_800ExtraBold,
  });
  const hydrated = useStore((s) => s.hydrated);
  // Never leave the splash up: a font that fails to load falls back to the system font,
  // and if saved data hasn't loaded after 4 s the app opens anyway.
  const fontsLoaded = fontsReady || Boolean(fontError);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!useStore.getState().hydrated) {
        // Open anyway, but read-only until the library arrives: an empty library saved now would replace
        // the real one, and syncing it would delete the person's workouts in the cloud.
        console.warn('wodstash: saved data took too long to load; opening without saving until it does.');
        setWritesBlocked(true);
        useStore.setState({ hydrated: true, loadIssue: 'slow' });
      }
    }, 4000);
    return () => clearTimeout(t);
  }, []);
  const seeded = useStore((s) => s.seeded);
  const loadIssue = useStore((s) => s.loadIssue);
  const { dark } = useAppTheme();

  useEffect(() => {
    if (hydrated && !seeded && !loadIssue) useStore.getState().seedSamples();
  }, [hydrated, seeded, loadIssue]);

  // The library couldn't be read: say so once (nothing on the phone or in the cloud was changed).
  useEffect(() => {
    if (loadIssue === 'failed')
      Alert.alert('Couldn’t open your workouts', 'Your saved workouts couldn’t be read, so wodstash won’t change or sync anything. Close wodstash and open it again. If this keeps happening, contact support.');
  }, [loadIssue]);

  // Phones stay portrait; tablets (shortest side 600+) may rotate, and the player uses landscape on them.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const { width, height } = Dimensions.get('screen');
    if (Math.min(width, height) < 600) void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);

  useEffect(() => {
    if (fontsLoaded && hydrated) void SplashScreen.hideAsync();
  }, [fontsLoaded, hydrated]);

  if (!fontsLoaded || !hydrated) return null;

  return (
    <ShareIntentProvider options={{ disabled: IS_EXPO_GO, resetOnBackground: true }}>
      <GestureHandlerRootView style={styles.root}>
        <HeroUINativeProvider config={{ textProps: { maxFontSizeMultiplier: 1.6 }, devInfo: { stylingPrinciples: false } }}>
          <ThemeSync />
          <AccountSync />
          {/* Signed in: the library follows the account to every device. */}
          <CloudSync />
          <ImportRunner />
          <ShareIntentHandler />
          {/* Finds streamed posts' videos for our player; it sits under every screen. */}
          <StreamResolver />
          <StreamImportHost />
          <StatusBar style={dark ? 'light' : 'dark'} />
          <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="import" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="record" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="merge" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="profile" />
            <Stack.Screen name="plan" />
            <Stack.Screen name="developer" />
            <Stack.Screen name="paywall" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="credits" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="stream-test" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="intro" options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }} />
            <Stack.Screen name="history" />
            <Stack.Screen name="workout/[id]/index" />
            <Stack.Screen name="workout/[id]/edit" />
            <Stack.Screen name="workout/[id]/review" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="workout/[id]/exercise" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="workout/[id]/play" options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }} />
          </Stack>
        </HeroUINativeProvider>
      </GestureHandlerRootView>
    </ShareIntentProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
