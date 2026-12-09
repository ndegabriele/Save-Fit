import { useRouter } from 'expo-router';
import { Check, X } from '@/components/ui/icons';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ui/action-button';
import { BottomBar } from '@/components/ui/bottom-bar';
import { ModalHeader } from '@/components/ui/modal-header';
import { RoundButton } from '@/components/ui/round-button';
import { MergeList } from '@/components/workout/merge-list';
import { haptic } from '@/lib/feedback';
import { workoutMinutes } from '@/lib/sequence';
import { useStore } from '@/lib/store';
import { Column } from '@/components/ui/column';

/**
 * Merge: pick workouts in the order you want to do them
 * (e.g. warm-up from A, main set from B, stretch from C).
 */
export default function MergeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const all = useStore((s) => s.workouts);
  const workouts = useMemo(() => all.filter((w) => w.status === 'ready'), [all]);
  const [order, setOrder] = useState<string[]>([]);

  const picked = useMemo(() => order.map((id) => workouts.find((w) => w.id === id)).filter((w) => w !== undefined), [order, workouts]);
  const total = picked.reduce((sum, w) => sum + workoutMinutes(w), 0);

  const toggle = (id: string) => setOrder((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  const create = () => {
    const id = useStore.getState().merge(order);
    haptic.success();
    // Like a fresh import: the workout page underneath, the editor on top to name it and set rounds and rests.
    router.replace({ pathname: '/workout/[id]', params: { id } });
    router.push({ pathname: '/workout/[id]/edit', params: { id, fresh: '1' } });
  };

  return (
    <View className="flex-1 bg-background pt-8">
      <Column>
      <ModalHeader title="Merge workouts" action={<RoundButton icon={X} label="Close" tone="ghost" size={40} onPress={() => router.back()} />} />

      <ScrollView
        contentContainerClassName="gap-3 px-5 pt-2"
        contentContainerStyle={{ paddingBottom: insets.bottom + 140 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
      >
        <MergeList workouts={workouts} order={order} onToggle={toggle} />
      </ScrollView>

      <BottomBar>
        <ActionButton icon={Check} label={order.length < 2 ? 'Pick at least 2' : `Merge ${order.length} workouts · ${total} min`} isDisabled={order.length < 2} onPress={create} />
      </BottomBar>
      </Column>
    </View>
  );
}
