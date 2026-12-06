import { Stepper } from '@/components/ui/stepper';
import { distanceLabel, shortDuration } from '@/lib/format';
import type { Exercise } from '@/lib/types';

/** The work amount for the exercise's type: seconds, reps or metres. Shared with the import review screen. */
export function WorkStepper({ ex, onChange }: { ex: Exercise; onChange: (p: Partial<Exercise>) => void }) {
  if (ex.mode === 'time') return <Stepper label="work" value={ex.durationSec} step={5} min={5} max={3600} format={shortDuration} onChange={(durationSec) => onChange({ durationSec })} />;
  if (ex.mode === 'reps') return <Stepper label="reps" value={ex.reps} min={1} max={200} onChange={(reps) => onChange({ reps })} />;
  const m = ex.distanceM ?? 400;
  // 25 m steps for short pieces (sled, ski, swim lengths), 100 m once it's a run.
  return <Stepper label="distance" value={m} step={m >= 1000 ? 100 : 25} min={25} max={50_000} format={distanceLabel} onChange={(distanceM) => onChange({ distanceM })} />;
}
