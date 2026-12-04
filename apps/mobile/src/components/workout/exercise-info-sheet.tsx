import { useEffect, useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { Sheet } from '@/components/ui/sheet';
import { AppText } from '@/components/ui/text';
import { ExerciseDetails } from '@/components/workout/exercise-details';
import { exKey } from '@/components/workout/exercise-carousel';
import { clipVideo } from '@/lib/stream';
import { VideoClip } from '@/components/workout/video-clip';
import { exerciseMeta } from '@/lib/format';
import type { Workout } from '@/lib/types';

const CLIP_W = 64;
const CLIP_H = 112; // 9:16, the shape of a reel

/**
 * How-to card for the workout page: the same instructions as everywhere else (ExerciseDetails), one exercise per
 * page. Swipe sideways to move through every exercise of the workout without closing it.
 * Each page has the move's clip looping small beside its name for reference.
 */
export function ExerciseInfoSheet({ workout, openKey, onClose }: { workout: Workout; openKey: string | null; onClose: () => void }) {
  const { width } = useWindowDimensions();
  // The pager bleeds over the sheet's 20 pt padding, so a page is the full screen width.
  const pageW = width;
  const items = workout.blocks.flatMap((block) => block.exercises.map((ex) => ({ key: exKey(block, ex), ex, video: clipVideo(ex, block.source ?? workout.source) })));
  const [page, setPage] = useState(0);
  const pager = useRef<ScrollViewInstance>(null);

  // Opening on a card jumps straight to that exercise.
  useEffect(() => {
    if (!openKey) return;
    const i = Math.max(0, items.findIndex((it) => it.key === openKey));
    setPage(i);
    requestAnimationFrame(() => pager.current?.scrollTo({ x: i * pageW, animated: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  return (
    <Sheet isOpen={openKey !== null} onClose={onClose} title={items.length > 1 ? `${page + 1} of ${items.length}` : 'How to'} heightRatio={0.85}>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onLayout={() => pager.current?.scrollTo({ x: page * pageW, animated: false })}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / pageW))}
        // Web has no momentum events.
        onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / pageW))}
        scrollEventThrottle={100}
        style={{ marginHorizontal: -20 }}
      >
        {items.map((it, i) => (
          <View key={it.key} style={{ width: pageW, paddingHorizontal: 20 }} className="gap-6">
            <View className="flex-row items-center gap-4">
              {it.video && it.ex.clip && Math.abs(i - page) <= 1 ? (
                <VideoClip uri={it.video} clip={it.ex.clip} paused={i !== page} width={CLIP_W} height={CLIP_H} className="rounded-[16px]" poster={it.ex.still} />
              ) : null}
              <View className="flex-1 gap-1">
                <AppText variant="title">{it.ex.name}</AppText>
                <AppText variant="caption" className="text-[14px] leading-[20px]">
                  {exerciseMeta(it.ex)}
                </AppText>
              </View>
            </View>
            <ExerciseDetails exercise={it.ex} />
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}
