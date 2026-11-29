import type { Category, Workout } from './types';

/**
 * Home search: every word typed must appear somewhere in the workout's title, coach, type or
 * exercise names ("kettlebell maya" finds Maya's kettlebell workouts). Case and order don't matter.
 */
// Category labels are passed in (not imported) so this stays a dependency-free unit for tests.
export function matchesQuery(w: Pick<Workout, 'title' | 'category' | 'creators' | 'blocks'>, query: string, labels?: Partial<Record<Category, string>>): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = [
    w.title,
    w.category,
    labels?.[w.category],
    ...w.creators.flatMap((c) => [c.name, c.handle]),
    ...w.blocks.flatMap((b) => b.exercises.map((e) => e.name)),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}
