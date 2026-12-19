# wodstash design system

Built on **HeroUI Native** (free, Apache-2.0) with **Uniwind** (Tailwind v4 for React Native). HeroUI Native supplies Button, Card, Chip, Tabs, Switch, TextField/Input/TextArea, ListGroup, Accordion, Dialog, Toast and PressableFeedback. Components HeroUI Native doesn't have yet are built from the **same semantic tokens**, so they read as part of the kit.

## Tokens (`apps/mobile/global.css`)

HeroUI's semantic tokens are re-skinned rather than replaced:

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | cool off-white | near-black | screens |
| `surface` / `surface-secondary` | white / grey | graphite | cards, rows, steppers |
| `accent` | electric lime + ink text | same | primary actions, timer ring, active filter |
| `violet` | violet | lighter violet | rest phase, tips, links |
| `cat-*` / `cat-*-ink` | pastels / saturated inks | deep tints / bright inks | workout cards by type (strength, HIIT, cardio, mobility, core, mixed) |

- **Radius**: `--radius: 0.75rem` (rounder than stock HeroUI). Cards use 28–30 px, buttons and pills are fully round.
- **Type**: Bricolage Grotesque ExtraBold for headings and big numbers (`hero`, `display`, `title`, `number` variants of `AppText`), Inter for everything people read.
- Icons: Phosphor, filled weight, exported under app names from `src/components/ui/icons.ts` and coloured from tokens through `<Icon color="token">`. X, +, ✓, − and link use the bold weight (thick stroke, no box), because Phosphor fills them inside a solid square (see `LINE_ICONS`). The "…" is DotsThreeOutline filled. The player's Done tick is `BoldCheck` (drawn as thick as the filled Pause bars), not Phosphor's Check. No other icon library, and no HeroUI built-in icons.

## 4px grid

Every spacing, size, radius, icon size and line height is a multiple of 4px.

- **Spacing and sizes:** use Tailwind steps (1 step = 4px). Don't use half steps (`gap-1.5`, `py-2.5`, `mt-0.5`). Arbitrary values must be multiples of 4 (`rounded-[32px]`).
- **Computed sizes:** pass them through `grid()` from `src/lib/grid.ts` (icon inside a round button, player ring, video height).
- **Icons:** 16, 20, 24, 32 and larger multiples of 4.
- **Radii:** HeroUI's derived radii are pinned to 4, 8, 8, 12, 20, 24, 36 and 48px in `global.css`. Cards use 24 or 32px.
- **Type:** font sizes follow the scale below, and every line height is on the grid.

| Variant | Size / line height |
|---|---|
| hero | 40 / 44 |
| display | 32 / 36 |
| title | 24 / 28 |
| headline | 18 / 24 |
| body | 16 / 24 |
| label | 14 / 20 |
| caption, overline | 12 / 16 |

- **Exceptions:** hairline borders (1–2px), letter spacing, and the 22px radius on content cards (`rounded-[22px]`: stat cards, exercise lists, tips buttons, import steps).
- **HeroUI internals:** HeroUI uses some half steps internally (6px gaps, 3px tab padding). These are overridden at the end of `global.css`.
- **Guard:** `npm test` runs `grid.test.mjs`, which fails on any off-grid value in `src/`.

## Custom components (`src/components/ui`)

`AppText`, `Icon`, `Tappable` (HeroUI PressableFeedback + haptics), `RoundButton`, `Stepper` (full width, or `compact` for a heading row), `Stat`, `ProgressRing` / `ProgressSquare` (timed moves and rest only; a rep move shows a solid disc with no ring), `ClockPill`, `Choice` / `ChoicePill`, `EmptyState`, `Confetti`, `Screen`, `Sheet`, `ActionRow`.

**One component per job.** When two screens show the same kind of thing, they use the same component, never a copy:

| Job | Component |
| --- | --- |
| A screen's main call to action (Start, Save, Merge…) | `ActionButton` (`xl` main, `lg` secondary / in sheets) |
| Actions pinned to the bottom of a screen, on a fade | `BottomBar` |
| Header of a sheet-style screen (title + close/done) | `ModalHeader` |
| "Are you sure?" before anything that can't be undone | `ConfirmDialog` |
| Ending a workout from the player: bottom `Sheet`, two 104 pt round buttons (red X End, lime play Keep going), clock paused while open | `EndWorkoutSheet` |
| The screen after a finished workout: animated lime tick, big total time, work/rest split bar, `Figure` stats, what you did per exercise, Done in a `BottomBar` | `FinishSummary` |
| A full-width row that opens a sheet of tips (Coach tips, Worth a quick check, Save a workout tips), and the dotted list inside it | `InfoButton` + `BulletList` |
| Small-caps heading over a group | `Section` |
| A number in a circle (exercise, step, merge pick) | `IndexBadge` |
| A group of settings rows, iOS Settings style: one rounded surface per group, 32 pt ink icon tiles (lime for Upgrade, red for Delete), hairlines inset to the text, explanations in a footnote under the group rather than long row descriptions | `SettingsList` + `SettingsRow` (`NavRow`, `SwitchRow` build on it) |
| Settings row with a switch | `SwitchRow` |
| Pick-one pills (filters, rest presets) | `Choice` / `ChoicePill` (selected = lime) |
| Pick-one lists that grew too long for pills (Edit workout's type & level, a part's kind & timing): a Settings row with the value opens a bottom sheet of grouped rows, lime tick on the pick, picks apply at once, Done closes | `OptionSheet` |
| A workout in a list (Home list view, Merge): 64 px picture, two-line title, type · min · coach, 44 px control | `WorkoutListTile` (plain surface on Home, category colour in Merge) |
| A workout's small picture | `Thumb` (+ `workoutThumbnail()`), `tinted` on plain surfaces |
| Coach avatar + name (+ handle) | `CreatorRow` (`inline` above parts in the preview) |
| An exercise's numbers (type, clip + trim, work, sets, rest) | `ExerciseNumbers` |
| A running clock (player header elapsed time, time on a rep move) | `ClockPill` (`md` header, `lg` inside the rep disc) |
| Step change in the player (exercise tile slides like a carousel) | `SlideSwap` (`stepIndex` on `ExerciseTile`) |
| The current move in the player (start countdown, video page, timer page): title, one meta line, tags, fixed height, p-5 all round | `ExerciseTile` |
| A workout not saved yet, beside its category tag on Home: equipment icons sliding through a small theme-coloured circle (Preparing), then the Done tick (Ready); circle only in the list view | `StatusTag` (circle: `EquipmentReel`, the same one as on "Preparing your workout") |
| An equipment type's icon (29 standard types + a generic weight for anything added by hand) | `EquipmentIcon` (drawings in `src/lib/equipment-icons.ts`) |
| Picking an exercise's equipment from the standard list (`src/lib/equipment.ts`): tags on a card, an A–Z tick list in a bottom `Sheet` | `EquipmentPicker` |
| A row in a multi-select list (icon, label, tick box on the right) | `CheckRow` |
| A Settings-style row that goes somewhere (screen, store, web page): icon, title, description, chevron or outward arrow | `NavRow` |
| The person's plan and what's left (Account, Get more workouts): plan name, big remaining number, bar, refill date, extra credits; lime tile when paid | `PlanCard` |
| One thing to buy, picked like a radio (paywall plans, packs): title, detail, price (+ struck-through regular price), note, lime badge | `PriceOption` |
| Restore purchases · Terms · Privacy under every buy button | `LegalLinks` |
| The account at the top of Settings (opens Profile), and the person's lime initials | `AccountRow` + `AccountAvatar` |
| A page pushed from Settings (Profile, Plan, Developer): back button, hero title, sections, main action pinned in a `BottomBar` | `Page` |
| iPad: a screen's content in one centred column (680 pt max) so rows and buttons don't run edge to edge; adds nothing on a phone | `Column` (built into `Screen`; `wide` opts out), widths from `src/lib/layout.ts` |

## iPad (`src/lib/layout.ts`)

The phone layout never changes for the iPad (Nick, 2026-12-06): every tablet rule sits behind `useLayout().tablet` (short side ≥ 600 pt), and on a phone the helpers return exactly what the screens used before.

- Home: tiles 2 per row upright, 3 sideways (`useHomeColumns`); list rows 2 per row. Tiles in a row share its height (`fill`).
- Home workout card (`WorkoutCard`, Dec 19): a card on a card. Plain surface card (never the category colour); the picture is its own rounded card inset 6 pt (radius 26 inside 32), shade rising from the bottom so the title (bottom, beside the coach) reads and the top shows more video. Exercises · level sit under the title; equipment icons (`EquipmentIcons`, icon-only chips, max 3 + "+N") top-right of the picture. The chin holds only the time (68 pt, category ink), favourite (`ink` tone) and Start as solid foreground circles, 56 pt (favourite turns lime when on); card glass wash 0.8.
- Calendar strip: day chips widen so whole chips fill the row to the right edge; the rest scroll.
- Every other screen, the player and the intro: one centred column (`Column`, `COLUMN_MAX` 680 pt). Width-based maths inside a column uses `useColumnWidth()`, not the window.
- Bottom sheets: 640 pt wide, centred (`useSheetWidth()` for pagers inside one).
- Before pushing a layout change, compare phone screenshots before and after: they must be pixel-identical.

## Motion (`src/lib/motion.ts`)

Following Emil Kowalski's design-engineering skills:

- Enter/exit: strong ease-out `cubic-bezier(0.23, 1, 0.32, 1)`. Movement on screen: `cubic-bezier(0.77, 0, 0.175, 1)`. Never ease-in.
- UI animations under 300 ms; press feedback 140 ms at scale 0.97; nothing scales up from 0.
- List entrances: 8 px rise + fade, 40 ms stagger capped at 8 items, never blocking taps.
- Timer ring moves linearly (constant motion).
- Reduced motion keeps fades and drops movement; confetti is skipped.
- Delight is saved for rare moments: finishing a workout (springy trophy + confetti).

## Workout ergonomics

- Player is always dark for contrast and calm.
- Main control 104 pt, prev/next 72 pt; the whole timer ring is a pause/resume target, the whole rep circle is a "done" target.
- Sounds on the last 3 seconds and on "go", haptic on every transition, screen kept awake.

## Colour themes

Four palettes, each with a light and a dark variant: wodstash (default), Bone, Mouse grey and Obsidian (dark in both: a lifted "dim" and a near-black). They are Uniwind themes in `apps/mobile/global.css`, registered in `metro.config.js` and resolved in `src/lib/palettes.ts`. Neutrals, the secondary colour (`--violet`) and the six category colours (`--cat-*`, fill + ink) change between palettes; the lime accent and status colours are shared. Don't use `dark:` classes: they only match the default dark theme. Use a token instead (for example `bg-veil`).

## Settings, Profile, Plan and Developer

Each job has its own page, so nothing about money or the account sits among the app's preferences:

- **Settings** (tab): `AccountRow` → Profile, a Plan row (plan + what's left) → Plan, and an Upgrade row on the free plan → paywall. Then the app's preferences (During workouts, Appearance, Privacy), Help, About (Terms, Privacy policy), and Developer.
- **Profile** (`/profile`): avatar, name, sign-in state; Sign out when signed in; Delete account. Sign in with Apple is the pinned main action when the person isn't signed in.
- **Plan** (`/plan`): `PlanCard`, packs, Manage subscription, Restore purchases. Pinned main action: Upgrade (free) or Get more workouts (Plus).
- **Paywall** (`/paywall`) and **Get more workouts** (`/credits`) stay modals with the buy button pinned in a `BottomBar` over `LegalLinks`.
- **Developer** (`/developer`): Dev save workout, sample workouts, server address, Claude key. Hidden in store builds (`isStoreBuild`), never behind `__DEV__` alone, because Release builds from Xcode still need it.

Every main call to action on these pages sits in a `BottomBar`, never in the scrolling content. Settings rows live in grouped `SettingsList`s like iOS Settings (Nick, Dec 10): related rows share one surface, never one card per setting; a row's subtitle is one short line and longer explanations go in the group's footer.
