import { ScrollView, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { ChoicePill } from '@/components/ui/choice';
import { Icon } from '@/components/ui/icon';
import { GridView, ListView, MoreHorizontal, Search, X } from '@/components/ui/icons';
import { RoundButton } from '@/components/ui/round-button';
import { AppText } from '@/components/ui/text';
import { InboxCard } from '@/components/workout/inbox-card';
import { CATEGORY_LABEL } from '@/lib/format';
import { useColor } from '@/lib/theme';
import type { Category } from '@/lib/types';

export type LibraryFilter = 'all' | 'favorites' | Category;

/** Top of the library: its size as the title, search with the view toggle and "…", then the filters. */
export function LibraryHeader({
  readyCount,
  query,
  onQuery,
  layout,
  onToggleLayout,
  onMore,
  filters,
  activeFilter,
  onFilter,
  onLayout,
  inbox = true,
}: {
  readyCount: number;
  query: string;
  onQuery: (q: string) => void;
  layout: 'cards' | 'list' | undefined;
  onToggleLayout: () => void;
  onMore: () => void;
  filters: LibraryFilter[];
  activeFilter: LibraryFilter;
  onFilter: (f: LibraryFilter) => void;
  onLayout?: (e: LayoutChangeEvent) => void;
  /** Shared links waiting to be imported (off in the intro, which shows a made-up library). */
  inbox?: boolean;
}) {
  return (
    <View className="gap-5 pb-1 pt-2" onLayout={onLayout}>
      {/* The library's size is the title (Nick, 2026-12-01). */}
      <AppText variant="hero" className="mt-3">
        {readyCount} {readyCount === 1 ? 'Workout' : 'Workouts'}
      </AppText>
      {/* Search with the view toggle and the "…" menu (History, Merge) on the same line. */}
      <View className="flex-row items-center gap-2">
        {/* Stays while a search is typed, even if deleting left one workout, so it can be cleared. */}
        <View className="flex-1">{readyCount > 1 || query ? <SearchField value={query} onChange={onQuery} /> : null}</View>
        <RoundButton icon={layout === 'list' ? GridView : ListView} label={layout === 'list' ? 'Show as cards' : 'Show as list'} size={48} feedback="select" onPress={onToggleLayout} />
        <RoundButton icon={MoreHorizontal} label="More" size={48} onPress={onMore} />
      </View>
      {filters.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2" className="-mx-5" contentContainerStyle={{ paddingHorizontal: 20 }}>
          {filters.map((c) => (
            <ChoicePill
              key={c}
              label={c === 'all' ? 'All' : c === 'favorites' ? 'Favourites' : CATEGORY_LABEL[c]}
              accessibilityLabel={`Show ${c === 'all' ? 'all' : c === 'favorites' ? 'favourites' : CATEGORY_LABEL[c]}`}
              selected={activeFilter === c}
              onPress={() => onFilter(c)}
            />
          ))}
        </ScrollView>
      ) : null}
      {inbox ? <InboxCard /> : null}
    </View>
  );
}

/** Search box above the filters: matches titles, coaches, types and exercise names. */
function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const muted = useColor('muted');
  const foreground = useColor('foreground');
  return (
    <View className="h-12 flex-row items-center gap-2 rounded-full bg-surface pl-4 pr-1 shadow-surface">
      <View className="shrink-0">
        <Icon icon={Search} size={20} color="muted" />
      </View>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder="Search workouts"
        placeholderTextColor={muted}
        // outlineStyle: the web preview draws a focus box inside the pill otherwise.
        style={{ flex: 1, minWidth: 0, color: foreground, fontSize: 16, height: 48, outlineStyle: 'none' } as object}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="never"
        accessibilityLabel="Search workouts"
      />
      {value ? <RoundButton icon={X} label="Clear search" tone="ghost" size={40} feedback="select" onPress={() => onChange('')} /> : null}
    </View>
  );
}
