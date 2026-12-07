import { cn } from 'heroui-native';
import { TextInput, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Search, X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { useColor } from '@/lib/theme';

/**
 * Pill search box with a clear button: the Library's search and the planner's workout picker use it.
 * `raised` sits on the page (white with a shadow); `inset` sits inside a sheet, which is already white.
 */
export function SearchField({
  value,
  onChange,
  placeholder = 'Search workouts',
  tone = 'raised',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  tone?: 'raised' | 'inset';
}) {
  const muted = useColor('muted');
  const foreground = useColor('foreground');
  return (
    <View className={cn('h-12 flex-row items-center gap-2 rounded-full pl-4 pr-1', tone === 'raised' ? 'bg-surface shadow-surface' : 'bg-surface-secondary')}>
      <View className="shrink-0">
        <Icon icon={Search} size={20} color="muted" />
      </View>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={muted}
        // outlineStyle: the web preview draws a focus box inside the pill otherwise.
        style={{ flex: 1, minWidth: 0, color: foreground, fontSize: 16, height: 48, outlineStyle: 'none' } as object}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="never"
        accessibilityLabel={placeholder}
      />
      {value ? <RoundButton icon={X} label="Clear search" tone="ghost" size={40} feedback="select" onPress={() => onChange('')} /> : null}
    </View>
  );
}
