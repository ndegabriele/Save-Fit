/**
 * The standard equipment list the exercise editor offers, so a wrong guess from the import can be
 * fixed with a tap. Labels are what the tags show; `aliases` catch the ways an import tends to
 * name the same thing ("dumbbell", "DBs", "pair of dumbbells").
 */
export const STANDARD_EQUIPMENT: readonly { label: string; aliases: string[] }[] = [
  { label: 'Dumbbells', aliases: ['dumbbell', 'db', 'dbs', 'pair of dumbbells', 'hand weights'] },
  { label: 'Kettlebells', aliases: ['kettlebell', 'kb', 'kbs'] },
  { label: 'Barbell', aliases: ['barbells', 'bar', 'olympic bar'] },
  { label: 'Weight plates', aliases: ['plate', 'plates', 'weight plate'] },
  { label: 'EZ bar', aliases: ['ez-bar', 'ez curl bar', 'curl bar'] },
  { label: 'Bench', aliases: ['benches', 'flat bench', 'incline bench', 'weight bench'] },
  { label: 'Box', aliases: ['plyo box', 'step', 'box or step', 'step-up box'] },
  { label: 'Mat', aliases: ['yoga mat', 'exercise mat', 'floor mat'] },
  { label: 'Resistance band', aliases: ['resistance bands', 'band', 'bands', 'long band', 'loop band'] },
  { label: 'Mini band', aliases: ['mini bands', 'booty band', 'glute band', 'mini loop band'] },
  { label: 'Pull-up bar', aliases: ['pull up bar', 'pullup bar', 'chin-up bar', 'bar for pull-ups'] },
  { label: 'Cable machine', aliases: ['cable', 'cables', 'cable station', 'pulley'] },
  { label: 'Smith machine', aliases: ['smith'] },
  { label: 'Squat rack', aliases: ['rack', 'power rack', 'squat stand'] },
  { label: 'Treadmill', aliases: ['treadmills', 'running machine'] },
  { label: 'Exercise bike', aliases: ['bike', 'stationary bike', 'spin bike', 'assault bike', 'air bike'] },
  { label: 'Rowing machine', aliases: ['rower', 'erg', 'rowing erg'] },
  { label: 'Jump rope', aliases: ['skipping rope', 'rope', 'speed rope'] },
  { label: 'Medicine ball', aliases: ['med ball', 'medicine balls'] },
  { label: 'Slam ball', aliases: ['slam balls'] },
  { label: 'Stability ball', aliases: ['swiss ball', 'exercise ball', 'gym ball', 'yoga ball'] },
  { label: 'Suspension trainer', aliases: ['trx', 'suspension straps', 'rings', 'gymnastic rings'] },
  { label: 'Sliders', aliases: ['slider', 'gliders', 'gliding discs', 'towel'] },
  { label: 'Battle ropes', aliases: ['battle rope', 'battling ropes'] },
  { label: 'Sandbag', aliases: ['sandbags'] },
  { label: 'Landmine', aliases: ['landmine attachment'] },
  { label: 'Ankle weights', aliases: ['ankle weight'] },
  { label: 'Foam roller', aliases: ['roller'] },
  { label: 'Yoga block', aliases: ['yoga blocks', 'block'] },
];

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const BY_NAME = new Map<string, string>();
for (const e of STANDARD_EQUIPMENT) {
  BY_NAME.set(key(e.label), e.label);
  for (const a of e.aliases) BY_NAME.set(key(a), e.label);
}

/** The standard label for a name the import gave, or the name itself (tidied) when it isn't one we know. */
export function standardEquipment(name: string): string {
  const k = key(name);
  return BY_NAME.get(k) ?? BY_NAME.get(k.replace(/\s*\(optional\)$/, '')) ?? name.trim();
}

/**
 * One tag per piece of equipment, named the way the standard list names it: "Kettlebell" from the
 * import and "Kettlebells" picked in the exercise editor become one "Kettlebells". Names off the
 * list keep their own spelling (first one wins, case ignored).
 */
export function uniqueEquipment(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const i of items) {
    const t = i.trim();
    if (!t) continue;
    const label = standardEquipment(t);
    if (seen.has(key(label))) continue;
    seen.add(key(label));
    out.push(label);
  }
  return out;
}

/** True when two equipment names mean the same thing. */
export function sameEquipment(a: string, b: string): boolean {
  return key(standardEquipment(a)) === key(standardEquipment(b));
}

/** A workout's equipment: everything its moves use, in order of first use. */
export function workoutEquipment(blocks: { exercises: { equipment: string[] }[] }[]): string[] {
  return uniqueEquipment(blocks.flatMap((b) => b.exercises.flatMap((e) => e.equipment)));
}
