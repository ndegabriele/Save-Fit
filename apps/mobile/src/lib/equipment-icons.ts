/**
 * One filled icon per standard equipment type (src/lib/equipment.ts), drawn for Save Fit
 * (Nick approved 2026-12-01). Same 256 grid as Phosphor: solid shapes, 16-unit lines, 10-unit
 * cut-outs, colour from currentColor. `Other` is for anything added by hand.
 * Each entry is the inside of an <svg viewBox="0 0 256 256">; mask ids are unique per icon.
 */
// Filled equipment icons on Phosphor's 256 grid: solid shapes, 16-unit bars, rounded ends,
// details cut out with masks. Colour is currentColor.
const M = (id: string, shapes: string, cuts: string) =>
  `<defs><mask id="eq-${id}"><rect width="256" height="256" fill="#fff"/>${cuts}</mask></defs><g mask="url(#eq-${id})">${shapes}</g>`;

export const EQUIPMENT_ICONS: Record<string, string> = {
  Dumbbells: `<g transform="rotate(-45 128 128)"><rect x="96" y="116" width="64" height="24" rx="8"/><rect x="40" y="76" width="56" height="104" rx="20"/><rect x="160" y="76" width="56" height="104" rx="20"/><rect x="16" y="100" width="32" height="56" rx="12"/><rect x="208" y="100" width="32" height="56" rx="12"/></g>`,

  Kettlebells: M('kb',
    `<rect x="64" y="24" width="128" height="104" rx="52"/><circle cx="128" cy="152" r="76"/><rect x="72" y="208" width="112" height="24" rx="8"/>`,
    `<rect x="92" y="52" width="72" height="56" rx="28" fill="#000"/><path d="M72 152a56 56 0 0 1 40-54" stroke="#000" stroke-width="10" fill="none" stroke-linecap="round"/>`),

  Barbell: `<path d="M200 64v128a16 16 0 0 1-16 16h-16a16 16 0 0 1-16-16v-56h-48v56a16 16 0 0 1-16 16H72a16 16 0 0 1-16-16V64a16 16 0 0 1 16-16h16a16 16 0 0 1 16 16v56h48V64a16 16 0 0 1 16-16h16a16 16 0 0 1 16 16M36 72h-4a16 16 0 0 0-16 16v32H8.27A8.18 8.18 0 0 0 0 127.470 8 8 0 0 0 8 136h8v32a16 16 0 0 0 16 16h4a4 4 0 0 0 4-4V76a4 4 0 0 0-4-4m220 55.470a8.180 8.180 0 0 0-8.250-7.470H240V88a16 16 0 0 0-16-16h-4a4 4 0 0 0-4 4v104a4 4 0 0 0 4 4h4a16 16 0 0 0 16-16v-32h8a8 8 0 0 0 8-8.530"/>`,

  'Weight plates': M('plate',
    `<circle cx="128" cy="128" r="108"/>`,
    `<circle cx="128" cy="128" r="80" fill="none" stroke="#000" stroke-width="10"/><circle cx="128" cy="128" r="22" fill="#000"/><rect x="96" y="40" width="64" height="16" rx="8" fill="#000"/>`),

  'EZ bar': `<path d="M48 128h28l14-22 20 44 18-44 18 44 20-44 14 22h28" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/><rect x="16" y="76" width="36" height="104" rx="14"/><rect x="204" y="76" width="36" height="104" rx="14"/>`,

  Bench: `<rect x="16" y="88" width="224" height="40" rx="16"/><rect x="48" y="120" width="24" height="88" rx="8"/><rect x="184" y="120" width="24" height="88" rx="8"/><rect x="28" y="192" width="64" height="24" rx="12"/><rect x="164" y="192" width="64" height="24" rx="12"/>`,

  Box: M('box',
    `<path d="M56 48h144a16 16 0 0 1 15.800 13.500l20 136A16 16 0 0 1 220 216H36a16 16 0 0 1-15.800-18.500l20-136A16 16 0 0 1 56 48"/>`,
    `<rect x="92" y="80" width="72" height="24" rx="12" fill="#000"/>`),

  Mat: M('mat',
    `<rect x="16" y="168" width="200" height="40" rx="12"/><circle cx="176" cy="128" r="64"/>`,
    `<circle cx="176" cy="128" r="24" fill="#000"/><path d="M176 80a48 48 0 1 1-48 48" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round"/><rect x="16" y="160" width="96" height="8" fill="#000"/>`),

  'Resistance band': `<rect x="20" y="92" width="216" height="72" rx="36" fill="none" stroke="currentColor" stroke-width="20" transform="rotate(-30 128 128)"/>`,

  'Mini band': `<circle cx="128" cy="128" r="80" fill="none" stroke="currentColor" stroke-width="44"/>`,

  'Pull-up bar': `<rect x="16" y="28" width="224" height="20" rx="10"/><path d="M92 40l16 64M164 40l-16 64M116 196l-4 40M140 196l4 40" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><circle cx="128" cy="92" r="22"/><rect x="100" y="120" width="56" height="80" rx="24"/>`,

  'Cable machine': M('cable',
    `<rect x="24" y="24" width="72" height="208" rx="16"/><rect x="88" y="32" width="112" height="16" rx="8"/><circle cx="188" cy="56" r="24"/><rect x="180" y="56" width="16" height="104" rx="8"/><rect x="148" y="152" width="80" height="32" rx="16"/>`,
    `<rect x="44" y="104" width="32" height="16" rx="4" fill="#000"/><rect x="44" y="136" width="32" height="16" rx="4" fill="#000"/><rect x="44" y="168" width="32" height="16" rx="4" fill="#000"/><rect x="44" y="200" width="32" height="12" rx="4" fill="#000"/><circle cx="188" cy="56" r="8" fill="#000"/>`),

  'Smith machine': `<rect x="40" y="24" width="20" height="200" rx="8"/><rect x="196" y="24" width="20" height="200" rx="8"/><rect x="16" y="212" width="224" height="20" rx="10"/><rect x="16" y="96" width="224" height="16" rx="8"/><rect x="72" y="64" width="28" height="80" rx="10"/><rect x="156" y="64" width="28" height="80" rx="10"/>`,

  'Squat rack': `<rect x="56" y="24" width="24" height="208" rx="8"/><rect x="176" y="24" width="24" height="208" rx="8"/><rect x="24" y="208" width="88" height="24" rx="10"/><rect x="144" y="208" width="88" height="24" rx="10"/><path d="M80 104h16v-16M176 104h-16v-16" fill="none" stroke="currentColor" stroke-width="16" stroke-linejoin="round" stroke-linecap="round"/><rect x="8" y="76" width="240" height="16" rx="8"/><rect x="16" y="48" width="28" height="72" rx="10"/><rect x="212" y="48" width="28" height="72" rx="10"/>`,

  Treadmill: M('tread',
    `<path d="M24 184h184l24-16v32l-24 16H40a16 16 0 0 1-16-16Z"/><path d="M196 184 172 72" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><rect x="140" y="32" width="88" height="48" rx="14"/><path d="M180 104h-72" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    `<circle cx="56" cy="200" r="7" fill="#000"/><circle cx="184" cy="200" r="7" fill="#000"/>`),

  'Exercise bike': M('bike',
    `<circle cx="176" cy="160" r="52"/><path d="M80 72l40 96h56M120 168l-36 52M200 72l-24 88" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/><rect x="48" y="52" width="72" height="28" rx="14"/><rect x="184" y="52" width="48" height="24" rx="12"/><rect x="40" y="208" width="200" height="24" rx="12"/>`,
    `<circle cx="176" cy="160" r="20" fill="#000"/>`),

  'Rowing machine': M('row',
    `<circle cx="64" cy="152" r="48"/><rect x="16" y="184" width="224" height="20" rx="10"/><rect x="128" y="148" width="56" height="28" rx="12"/><path d="M216 184 228 132" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><path d="M96 120h64" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><rect x="24" y="200" width="20" height="32" rx="8"/><rect x="212" y="200" width="20" height="32" rx="8"/>`,
    `<circle cx="64" cy="152" r="16" fill="#000"/>`),

  'Jump rope': `<path d="M64 96v40c0 120 128 120 128 0V96" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><rect x="44" y="16" width="40" height="88" rx="20"/><rect x="172" y="16" width="40" height="88" rx="20"/>`,

  'Medicine ball': M('med',
    `<circle cx="128" cy="128" r="108"/>`,
    `<path d="M20 128h216M128 20v216" stroke="#000" stroke-width="10"/><path d="M52 52a108 108 0 0 1 0 152M204 52a108 108 0 0 0 0 152" fill="none" stroke="#000" stroke-width="10"/>`),

  'Slam ball': M('slam',
    `<circle cx="128" cy="128" r="108"/>`,
    `<path d="M20 104h216M20 152h216" stroke="#000" stroke-width="10"/>`),

  'Stability ball': M('stab',
    `<circle cx="128" cy="116" r="100"/><rect x="40" y="216" width="176" height="16" rx="8"/>`,
    `<path d="M68 104a64 64 0 0 1 48-52" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round"/>`),

  'Suspension trainer': `<circle cx="128" cy="32" r="16"/><path d="M128 40 72 176M128 40l56 136" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><rect x="40" y="172" width="64" height="32" rx="16"/><rect x="152" y="172" width="64" height="32" rx="16"/>`,

  Sliders: M('slide',
    `<ellipse cx="80" cy="176" rx="64" ry="32"/><rect x="16" y="176" width="128" height="20"/><ellipse cx="80" cy="196" rx="64" ry="32"/><ellipse cx="176" cy="88" rx="64" ry="32"/><rect x="112" y="88" width="128" height="20"/><ellipse cx="176" cy="108" rx="64" ry="32"/>`,
    `<ellipse cx="80" cy="176" rx="64" ry="32" fill="none" stroke="#000" stroke-width="10"/><ellipse cx="176" cy="88" rx="64" ry="32" fill="none" stroke="#000" stroke-width="10"/>`),

  'Battle ropes': `<rect x="208" y="56" width="32" height="160" rx="10"/><path d="M208 104c-24 0-28-28-52-28s-28 28-52 28-28-28-52-28" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><path d="M208 168c-24 0-28-28-52-28s-28 28-52 28-28-28-52-28" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><rect x="16" y="60" width="40" height="32" rx="14"/><rect x="16" y="124" width="40" height="32" rx="14"/>`,

  Sandbag: M('sand',
    `<rect x="16" y="88" width="224" height="120" rx="56"/><path d="M88 96c0-56 80-56 80 0" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,
    `<rect x="60" y="88" width="10" height="120" fill="#000"/><rect x="186" y="88" width="10" height="120" fill="#000"/>`),

  Landmine: `<rect x="16" y="200" width="72" height="32" rx="12"/><path d="M52 208 196 64" stroke="currentColor" stroke-width="16" stroke-linecap="round"/><rect x="172" y="16" width="32" height="104" rx="12" transform="rotate(45 188 68)"/><path d="M196 64l28-28" stroke="currentColor" stroke-width="16" stroke-linecap="round"/>`,

  'Ankle weights': M('ankle',
    `<rect x="16" y="80" width="192" height="96" rx="32"/><rect x="176" y="104" width="64" height="48" rx="16"/>`,
    `<rect x="57" y="80" width="10" height="96" fill="#000"/><rect x="97" y="80" width="10" height="96" fill="#000"/><rect x="137" y="80" width="10" height="96" fill="#000"/><rect x="196" y="120" width="28" height="16" rx="6" fill="#000"/>`),

  'Foam roller': M('foam',
    `<ellipse cx="56" cy="128" rx="40" ry="56"/><rect x="56" y="72" width="144" height="112"/><ellipse cx="200" cy="128" rx="40" ry="56"/>`,
    `<ellipse cx="56" cy="128" rx="40" ry="56" fill="none" stroke="#000" stroke-width="10"/><ellipse cx="56" cy="128" rx="12" ry="18" fill="#000"/>`),

  'Yoga block': M('yoga',
    `<path d="M32 92 128 48l96 44v84l-96 44-96-44Z" stroke="currentColor" stroke-width="16" stroke-linejoin="round"/>`,
    `<path d="M32 92l96 44 96-44M128 136v84" fill="none" stroke="#000" stroke-width="10" stroke-linejoin="round"/>`),

  // Anything added by hand that isn't on the standard list.
  Other: M('other',
    `<rect x="84" y="24" width="88" height="80" rx="40"/><path d="M72 88h112a16 16 0 0 1 15.600 12.400l24 104A16 16 0 0 1 208 224H48a16 16 0 0 1-15.600-19.600l24-104A16 16 0 0 1 72 88"/>`,
    `<rect x="108" y="48" width="40" height="40" rx="20" fill="#000"/><rect x="88" y="152" width="80" height="10" rx="5" fill="#000"/>`),
};
