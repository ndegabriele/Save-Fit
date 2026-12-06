import type { ReactNode } from 'react';
import { View } from 'react-native';
import { COLUMN_MAX, useLayout } from '@/lib/layout';

/**
 * Keeps a screen's content in one centred column on a tablet, so rows, fields and buttons don't run
 * the full width of an iPad. On a phone it adds nothing at all: the children render exactly as before.
 */
export function Column({ children, max = COLUMN_MAX, backdrop = false }: { children: ReactNode; max?: number; /** Paint the screen colour either side (for screens with no background of their own). */ backdrop?: boolean }) {
  const { tablet } = useLayout();
  if (!tablet) return <>{children}</>;
  const column = <View style={{ flex: 1, width: '100%', maxWidth: max, alignSelf: 'center' }}>{children}</View>;
  return backdrop ? <View className="flex-1 bg-background">{column}</View> : column;
}
