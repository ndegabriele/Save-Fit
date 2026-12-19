/**
 * One filled icon per standard equipment type (src/lib/equipment.ts), drawn for wodstash to sit
 * beside the app's Phosphor Fill icons (redrawn 2026-12-08). Rules, so new icons stay in the set:
 * - 256 grid, artwork inside 16–240 and centred; balls and round bodies are r 104 like Phosphor.
 * - Every line (bars, cables, ropes, straps) is 16 wide with round caps and joins.
 * - Every cut-out (holes, gaps, slots) is 16 wide, and an icon has at most two kinds of detail.
 * - Corners: 16 on big shapes, 8 on small ones. Colour comes from currentColor.
 * Each entry is the inside of an <svg viewBox="0 0 256 256">; mask ids are unique per icon.
 */
const M = (id: string, shapes: string, cuts: string) =>
  `<defs><mask id="eq-${id}"><rect width="256" height="256" fill="#fff"/>${cuts}</mask></defs><g mask="url(#eq-${id})">${shapes}</g>`;
const L = 'fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"';
const C = 'fill="none" stroke="#000" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"';

export const EQUIPMENT_ICONS: Record<string, string> = {
  Dumbbells: `<g transform="rotate(-45 128 128)"><rect x="88" y="120" width="80" height="16" rx="8"/><rect x="56" y="64" width="48" height="128" rx="16"/><rect x="152" y="64" width="48" height="128" rx="16"/><rect x="24" y="88" width="48" height="80" rx="16"/><rect x="184" y="88" width="48" height="80" rx="16"/></g>`,

  Kettlebells: M('kb',
    `<rect x="68" y="16" width="120" height="112" rx="52"/><circle cx="128" cy="152" r="80"/>`,
    `<rect x="92" y="40" width="72" height="56" rx="28" fill="#000"/><rect x="0" y="224" width="256" height="32" fill="#000"/>`),

  Barbell: `<path d="M200 64v128a16 16 0 0 1-16 16h-16a16 16 0 0 1-16-16v-56h-48v56a16 16 0 0 1-16 16H72a16 16 0 0 1-16-16V64a16 16 0 0 1 16-16h16a16 16 0 0 1 16 16v56h48V64a16 16 0 0 1 16-16h16a16 16 0 0 1 16 16M36 72h-4a16 16 0 0 0-16 16v32H8.27A8.18 8.18 0 0 0 0 127.470 8 8 0 0 0 8 136h8v32a16 16 0 0 0 16 16h4a4 4 0 0 0 4-4V76a4 4 0 0 0-4-4m220 55.470a8.180 8.180 0 0 0-8.250-7.470H240V88a16 16 0 0 0-16-16h-4a4 4 0 0 0-4 4v104a4 4 0 0 0 4 4h4a16 16 0 0 0 16-16v-32h8a8 8 0 0 0 8-8.530"/>`,

  'Weight plates': M('plate',
    `<circle cx="128" cy="128" r="104"/>`,
    `<circle cx="128" cy="128" r="64" ${C}/><circle cx="128" cy="128" r="16" fill="#000"/>`),

  'EZ bar': `<path d="M48 136h28l18-24 17 24 17-24 17 24 17-24 18 24h28" ${L}/><rect x="16" y="56" width="40" height="144" rx="16"/><rect x="200" y="56" width="40" height="144" rx="16"/>`,

  Bench: `<rect x="16" y="64" width="224" height="48" rx="16"/><path d="M64 112v80M192 112v80M40 192h48M168 192h48" ${L}/>`,

  Box: M('box',
    `<path d="M60 40h136a16 16 0 0 1 15.800 13.500l24 152A16 16 0 0 1 220 224H36a16 16 0 0 1-15.800-18.500l24-152A16 16 0 0 1 60 40"/>`,
    `<path d="M100 88h56" ${C}/>`),

  Mat: M('mat',
    `<circle cx="168" cy="128" r="72"/><rect x="16" y="168" width="160" height="32" rx="8"/>`,
    `<circle cx="168" cy="128" r="24" fill="#000"/>`),

  'Resistance band': `<rect x="24" y="96" width="208" height="64" rx="32" fill="none" stroke="currentColor" stroke-width="24" transform="rotate(-30 128 128)"/>`,

  'Mini band': M('mini',
    `<circle cx="128" cy="128" r="104"/>`,
    `<circle cx="128" cy="128" r="64" fill="#000"/>`),

  'Pull-up bar': `<rect x="16" y="24" width="224" height="24" rx="12"/><path d="M96 40l14 72M160 40l-14 72" ${L}/><circle cx="128" cy="92" r="24"/><rect x="100" y="124" width="56" height="108" rx="28"/>`,

  'Cable machine': M('cable',
    `<rect x="24" y="24" width="72" height="208" rx="16"/><path d="M96 40h96M192 40v120" ${L}/><circle cx="192" cy="56" r="24"/><rect x="144" y="160" width="96" height="24" rx="12"/>`,
    `<path d="M48 128h24M48 160h24M48 192h24" ${C}/>`),

  'Smith machine': `<path d="M48 32v184M208 32v184M24 32h208M24 216h208M24 120h208" ${L}/><rect x="72" y="80" width="24" height="80" rx="8"/><rect x="160" y="80" width="24" height="80" rx="8"/>`,

  'Squat rack': `<path d="M72 32v184M184 32v184M40 216h64M152 216h64M8 96h240" ${L}/><path d="M72 112h16v-24M184 112h-16v-24" ${L}/><rect x="16" y="56" width="24" height="80" rx="8"/><rect x="216" y="56" width="24" height="80" rx="8"/>`,

  Treadmill: `<rect x="16" y="184" width="224" height="40" rx="16"/><path d="M200 184 176 80M176 112h-64" ${L}/><rect x="144" y="40" width="88" height="48" rx="16"/>`,

  'Exercise bike': M('bike',
    `<circle cx="168" cy="152" r="56"/><path d="M96 64l24 104h48M168 152 200 64M120 168l-32 48" ${L}/><rect x="56" y="48" width="72" height="24" rx="12"/><rect x="176" y="48" width="56" height="24" rx="12"/><path d="M40 224h176" ${L}/>`,
    `<circle cx="168" cy="152" r="16" fill="#000"/>`),

  'Rowing machine': M('row',
    `<circle cx="72" cy="136" r="56"/><path d="M24 192h208M40 192v32M216 192v32" ${L}/><rect x="136" y="160" width="64" height="24" rx="12"/><path d="M224 192l8-48" ${L}/>`,
    `<circle cx="72" cy="136" r="16" fill="#000"/>`),

  'Jump rope': `<path d="M56 104v24c0 128 144 128 144 0v-24" ${L}/><rect x="36" y="24" width="40" height="88" rx="20"/><rect x="180" y="24" width="40" height="88" rx="20"/>`,

  'Medicine ball': M('med',
    `<circle cx="128" cy="128" r="104"/>`,
    `<path d="M56 48a112 112 0 0 1 0 160M200 48a112 112 0 0 0 0 160" ${C}/>`),

  'Slam ball': M('slam',
    `<circle cx="128" cy="128" r="104"/>`,
    `<path d="M16 128h224" ${C}/>`),

  'Stability ball': M('stab',
    `<circle cx="128" cy="128" r="104"/>`,
    `<path d="M68 120a64 64 0 0 1 52-52" ${C}/>`),

  'Suspension trainer': `<rect x="104" y="16" width="48" height="24" rx="12"/><path d="M128 40 72 176M128 40l56 136" ${L}/><rect x="40" y="176" width="64" height="32" rx="16"/><rect x="152" y="176" width="64" height="32" rx="16"/>`,

  Sliders: M('slide',
    `<ellipse cx="88" cy="176" rx="72" ry="32"/><rect x="16" y="176" width="144" height="24"/><ellipse cx="88" cy="200" rx="72" ry="32"/><ellipse cx="168" cy="80" rx="72" ry="32"/><rect x="96" y="80" width="144" height="24"/><ellipse cx="168" cy="104" rx="72" ry="32"/>`,
    `<ellipse cx="88" cy="176" rx="72" ry="32" fill="none" stroke="#000" stroke-width="16"/><ellipse cx="168" cy="80" rx="72" ry="32" fill="none" stroke="#000" stroke-width="16"/>`),

  'Battle ropes': `<rect x="208" y="48" width="32" height="160" rx="16"/><path d="M208 96c-24 0-28-24-52-24s-28 24-52 24-28-24-48-24M208 168c-24 0-28-24-52-24s-28 24-52 24-28-24-48-24" ${L}/><rect x="16" y="56" width="48" height="32" rx="16"/><rect x="16" y="128" width="48" height="32" rx="16"/>`,

  Sandbag: M('sand',
    `<rect x="16" y="96" width="224" height="120" rx="56"/><path d="M96 104c0-48 64-48 64 0" ${L}/>`,
    `<path d="M72 96v120M184 96v120" stroke="#000" stroke-width="16"/>`),

  Landmine: `<rect x="16" y="200" width="72" height="32" rx="16"/><path d="M52 216 200 68l24-24" ${L}/><rect x="168" y="16" width="40" height="112" rx="16" transform="rotate(45 188 72)"/>`,

  'Ankle weights': M('ankle',
    `<rect x="16" y="80" width="176" height="96" rx="32"/><rect x="160" y="104" width="80" height="48" rx="16"/>`,
    `<path d="M76 80v96M132 80v96" stroke="#000" stroke-width="16"/>`),

  'Foam roller': M('foam',
    `<ellipse cx="60" cy="128" rx="44" ry="64"/><rect x="60" y="64" width="136" height="128"/><ellipse cx="196" cy="128" rx="44" ry="64"/>`,
    `<ellipse cx="60" cy="128" rx="44" ry="64" fill="none" stroke="#000" stroke-width="16"/>`),

  'Yoga block': M('yoga',
    `<path d="M24 100 128 52l104 48v64l-104 48-104-48Z" stroke="currentColor" stroke-width="16" stroke-linejoin="round"/>`,
    `<path d="M24 100l104 48 104-48M128 148v72" ${C}/>`),

  // "No equipment": the Dumbbells icon struck through, the line 16 wide with a 16 gap either side (Nick, 2026-12-19).
  'No equipment':
    M('none', `<g transform="rotate(-45 128 128)"><rect x="88" y="120" width="80" height="16" rx="8"/><rect x="56" y="64" width="48" height="128" rx="16"/><rect x="152" y="64" width="48" height="128" rx="16"/><rect x="24" y="88" width="48" height="80" rx="16"/><rect x="184" y="88" width="48" height="80" rx="16"/></g>`, `<path d="M40 40 216 216" stroke="#000" stroke-width="48" stroke-linecap="round"/>`) +
    `<path d="M40 40 216 216" ${L}/>`,

  // Anything added by hand that isn't on the standard list.
  Other: M('other',
    `<rect x="84" y="20" width="88" height="88" rx="44"/><path d="M72 88h112a16 16 0 0 1 15.600 12.400l24 104A16 16 0 0 1 208 224H48a16 16 0 0 1-15.600-19.600l24-104A16 16 0 0 1 72 88"/>`,
    `<circle cx="128" cy="64" r="20" fill="#000"/>`),
};
