import { useColorScheme } from 'react-native';
import { resolveTheme } from './palettes';
import { useStore } from './store';

/** Whether the app is showing a dark theme now (chosen palette + mode + the device's scheme), as the root layout resolves it. */
export function useDarkTheme(): boolean {
  const scheme = useColorScheme();
  const theme = useStore((s) => s.settings.theme);
  const palette = useStore((s) => s.settings.palette ?? 'default');
  return resolveTheme(palette, theme, scheme).dark;
}
