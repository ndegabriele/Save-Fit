import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AppText } from './text';

/**
 * Top of every sheet-style screen (Save a workout, Merge, Check before saving, Exercise):
 * the title on the left, its one button (close or done) on the right.
 */
export function ModalHeader({ title, overline, caption, action }: { title: string; overline?: string; caption?: string | null; action: ReactNode }) {
  return (
    <View className="flex-row items-start justify-between gap-3 px-5 pb-3">
      <View className="min-w-0 flex-1 gap-1">
        {overline ? <AppText variant="overline">{overline}</AppText> : null}
        <AppText variant="title" numberOfLines={2}>
          {title}
        </AppText>
        {caption ? (
          <AppText variant="caption" numberOfLines={1}>
            {caption}
          </AppText>
        ) : null}
      </View>
      {action}
    </View>
  );
}
