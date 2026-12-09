import type { BottomTabBarProps } from 'expo-router/tabs';
import { Tabs, useRouter } from 'expo-router';
import { FloatingTabBar } from '@/components/home/floating-tab-bar';
import { homeTab } from '@/lib/home-tab';

function FloatingBar({ state, navigateToTab }: BottomTabBarProps) {
  const router = useRouter();
  return (
    <FloatingTabBar
      current={state.routes[state.index]?.name}
      onTab={(name) => {
        if (name === 'index') homeTab.tapped();
        const key = state.routes.find((r) => r.name === name)?.key;
        if (key) navigateToTab(key);
      }}
      onSave={() => router.push('/import')}
    />
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <FloatingBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Workouts' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}
