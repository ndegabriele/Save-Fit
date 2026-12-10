import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BottomBar } from './bottom-bar';
import { ChevronLeft } from './icons';
import { RoundButton } from './round-button';
import { Screen } from './screen';
import { AppText } from './text';

/**
 * A page pushed from Settings (Profile, Plan, Developer): back button, big title (+ one line under it),
 * the page's sections, and its main action pinned to the bottom in a BottomBar when it has one.
 */
export function Page({ title, caption, children, bottom }: { title: string; caption?: string; children: ReactNode; /** The page's main action(s), pinned to the bottom. */ bottom?: ReactNode }) {
  const router = useRouter();
  return (
    <Screen>
      <View className="flex-row items-center px-5 pb-2 pt-3">
        <RoundButton icon={ChevronLeft} label="Back" onPress={() => router.back()} />
      </View>
      <ScrollView
        contentContainerClassName="gap-8 px-5 pt-2"
        contentContainerStyle={{ paddingBottom: bottom ? 200 : 64 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
      >
        <View className="gap-2">
          <AppText variant="hero">{title}</AppText>
          {caption ? (
            <AppText variant="body" className="text-muted">
              {caption}
            </AppText>
          ) : null}
        </View>
        {children}
      </ScrollView>
      {bottom ? <BottomBar>{bottom}</BottomBar> : null}
    </Screen>
  );
}
