import { Children, type ReactNode } from 'react';
import { View } from 'react-native';

/**
 * A group of settings rows (NavRow, SwitchRow, AccountRow, an audio control) as a plain list on the
 * page: no card behind it, a hairline between rows. Nick (2026-12-10): a card around one or two
 * settings makes the screen look busy.
 */
export function SettingsList({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <View>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 ? <View className="h-px bg-separator" /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}
