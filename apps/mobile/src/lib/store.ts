import type { Mode, Palette } from './palettes';
import { kv } from './kv';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { debouncedJSONStorage, setWritesBlocked } from './persist';
import { uid } from './id';
import { mergeWorkouts } from './merge';
import { mergeSides, normalizeDraft, withCreator, withItems, type WorkoutDraft } from './normalize';
import { SAMPLE_WORKOUTS } from './samples';
import { dropStreamAddresses } from './stream';
import { dropFile, LOCAL } from './local-files';
import { STARTER_LINKS } from './starter-links';
import type { Exercise, Session, SourceItem, Workout } from './types';
import { snapTime, type Plan } from './plan';

export interface Settings {
  /** Seconds of "get ready" countdown before each timed exercise. */
  countdownSec: number;
  /** Beeps and chimes. */
  sfx: boolean;
  /** 0–1. */
  sfxVolume: number;
  /** The coach's spoken countdown and cues. */
  voice: boolean;
  /** 0–1. */
  voiceVolume: number;
  /** Which coach voice counts down. */
  coach: 'noah' | 'samantha';
  haptics: boolean;
  /** Say play, pause, next or previous during a workout. Off until the user turns it on (needs the mic). */
  voiceCommands: boolean;
  /** Save finished workouts to Apple Health / Health Connect. Off until the user connects it. */
  health: boolean;
  /** Show the coach's video clip in the player when available. */
  showVideo: boolean;
  theme: Mode;
  /** Colour theme; each has its own light and dark. */
  palette: Palette;
  /** Optional override of the server URL baked into the build. */
  apiUrl: string;
  /** Home's workouts as big video cards or a compact list. */
  homeLayout: 'cards' | 'list';
  /** Imports and fixes may be sent, anonymously, to train wodstash's own model. Off until the user says yes. */
  shareImports: boolean;
  /** A notification on days a workout is planned. On by default; the phone asks permission when the first workout is planned. */
  workoutReminders: boolean;
  /** When that reminder comes, minutes after midnight (earlier when the first workout starts within the hour). */
  reminderMinutes: number;
  /** Important account notes, such as the free trial ending. */
  accountAlerts: boolean;
  /**
   * The person agreed, before their first import, that posts, notes and videos go to our server and
   * to the AI models that write workouts (App Store 5.1.2(i): name third-party AI and ask first).
   */
  aiConsent: boolean;
}

interface State {
  workouts: Workout[];
  settings: Settings;
  seeded: boolean;
  /** The intro slides were shown (first launch); Settings → Play intro shows them again. */
  introSeen: boolean;
  setIntroSeen: () => void;
  hydrated: boolean;
  /**
   * Why the saved library isn't in memory although the app opened: 'slow' (still loading after the
   * start-up wait) or 'failed' (it couldn't be read). Either way nothing is seeded, saved or synced,
   * so the real library on the phone and in the cloud stays as it was. Null once it has loaded.
   */
  loadIssue: 'slow' | 'failed' | null;
  /** Links waiting to be imported (shown on the library). */
  inbox: string[];
  dismissLink: (url: string) => void;
  seedSamples: () => void;
  /** Adds back any sample workout that isn't in the library; returns how many. */
  addMissingSamples: () => number;
  /** `stream`: the post plays from the original (never a copy of ours), with a picture the phone took. */
  addProcessing: (input: {
    url?: string | null;
    text?: string | null;
    jobId: string;
    uploadJobId?: string | null;
    /** A streamed post: the cover and the coach's picture kept on this phone, and a carousel's items. */
    stream?: { thumbnailUrl?: string | null; avatarUrl?: string | null; items?: SourceItem[] | null } | null;
  }) => string;
  completeImport: (id: string, draft: WorkoutDraft) => void;
  failImport: (id: string, error: string) => void;
  setStage: (id: string, stage: string) => void;
  update: (id: string, fn: (w: Workout) => Workout) => void;
  remove: (id: string) => void;
  duplicate: (id: string) => string | null;
  merge: (ids: string[], title?: string) => string;
  markPlayed: (id: string, completed: boolean) => void;
  toggleFavorite: (id: string) => void;
  /** Workouts placed on the calendar. */
  plans: Plan[];
  /** Every time a workout was played, newest first. */
  sessions: Session[];
  logSession: (s: Omit<Session, 'id'>) => string;
  removeSession: (id: string) => void;
  addPlan: (input: Omit<Plan, 'id'>) => string;
  updatePlan: (id: string, patch: Partial<Omit<Plan, 'id'>>) => void;
  removePlan: (id: string) => void;
  setSettings: (patch: Partial<Settings>) => void;
}

export const DEFAULT_SETTINGS: Settings = {
  countdownSec: 5,
  sfx: true,
  sfxVolume: 0.7,
  voice: true,
  voiceVolume: 1,
  coach: 'noah',
  haptics: true,
  voiceCommands: false,
  health: false,
  showVideo: true,
  theme: 'system',
  palette: 'default',
  apiUrl: '',
  homeLayout: 'cards',
  shareImports: false,
  workoutReminders: true,
  reminderMinutes: 8 * 60,
  accountAlerts: true,
  aiConsent: false,
};

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      workouts: [],
      settings: DEFAULT_SETTINGS,
      seeded: false,
      introSeen: false,
      setIntroSeen: () => set({ introSeen: true }),
      hydrated: false,
      loadIssue: null,
      inbox: STARTER_LINKS,
      dismissLink: (url) => set({ inbox: get().inbox.filter((u) => u !== url) }),

      seedSamples: () => {
        if (get().seeded) return;
        const now = Date.now();
        const samples = SAMPLE_WORKOUTS.map((draft, i) =>
          normalizeDraft(draft, { id: uid(), createdAt: now - i * 60_000, timesCompleted: 0 }, uid, now - i * 60_000),
        );
        set({ workouts: [...get().workouts, ...samples], seeded: true });
      },

      addMissingSamples: () => {
        const have = new Set(get().workouts.map((w) => w.title));
        const now = Date.now();
        const missing = SAMPLE_WORKOUTS.filter((d) => d.title && !have.has(d.title)).map((draft, i) =>
          normalizeDraft(draft, { id: uid(), createdAt: now - i * 60_000, timesCompleted: 0 }, uid, now - i * 60_000),
        );
        if (missing.length) set({ workouts: [...get().workouts, ...missing], seeded: true });
        return missing.length;
      },

      addProcessing: ({ url, text, jobId, uploadJobId, stream }) => {
        const id = uid();
        const now = Date.now();
        const placeholder: Workout = {
          id,
          title: 'Reading your workout…',
          category: 'mixed',
          difficulty: 'intermediate',
          creators: [],
          equipment: [],
          targetMuscles: [],
          blocks: [],
          tips: [],
          assumptions: [],
          // The coach's picture waits in the source until the import names the coach (completeImport).
          source: stream
            ? {
                url: url ?? null,
                streamed: true,
                thumbnailUrl: stream.thumbnailUrl ?? null,
                ...(stream.items?.length ? { items: stream.items } : {}),
                ...(stream.avatarUrl ? { creator: { name: '', avatarUrl: stream.avatarUrl } } : {}),
              }
            : { url: url ?? null },
          sharedText: text ?? null,
          uploadJobId: uploadJobId ?? null,
          status: 'processing',
          jobId,
          jobStage: 'queued',
          createdAt: now,
          updatedAt: now,
          timesCompleted: 0,
        };
        set({ workouts: [placeholder, ...get().workouts] });
        return id;
      },

      completeImport: (id, draft) =>
        get().update(id, (w) => {
          let done = normalizeDraft(draft, w, uid, Date.now());
          // A streamed post's coach picture was kept on this phone: the server never asks the platform for it.
          // A coach's name the phone read from the post (Facebook) stands in for one the import couldn't give.
          const kept = w.source?.streamed ? w.source.creator : null;
          if (kept?.avatarUrl || kept?.name) done = withCreator(done, kept);
          // A streamed carousel or photo post: every part knows its items, and each clip moves to its own video.
          if (w.source?.streamed && w.source.url && w.source.items?.length) done = withItems(done, w.source.url, w.source.items);
          return { ...done, needsReview: true };
        }),

      failImport: (id, error) =>
        get().update(id, (w) => ({ ...w, status: 'failed', error, jobId: null, updatedAt: Date.now() })),

      setStage: (id, stage) => get().update(id, (w) => (w.jobStage === stage ? w : { ...w, jobStage: stage })),

      toggleFavorite: (id) => get().update(id, (w) => ({ ...w, favorite: !w.favorite })),

      // Addresses found for streamed posts run out, so a workout never keeps one (lib/stream-video remembers them apart).
      update: (id, fn) =>
        set({ workouts: get().workouts.map((w) => (w.id === id ? dropStreamAddresses(fn(w)) : w)) }),

      // Deleting a workout also takes it off the calendar.
      remove: (id) => {
        const gone = get().workouts.find((w) => w.id === id);
        const workouts = get().workouts.filter((w) => w.id !== id);
        set({ workouts, plans: get().plans.filter((p) => p.workoutId !== id) });
        // A streamed post's cover kept on this phone goes too, unless another workout (a merged one) still shows it.
        for (const path of gone ? keptFiles(gone) : []) if (!workouts.some((w) => keptFiles(w).includes(path))) dropFile(path);
      },

      sessions: [],
      logSession: (s) => {
        const id = uid();
        set({ sessions: [{ ...s, id }, ...get().sessions] });
        return id;
      },
      removeSession: (id) => set({ sessions: get().sessions.filter((x) => x.id !== id) }),

      plans: [],
      addPlan: (input) => {
        const plan: Plan = { ...input, id: uid(), minutes: snapTime(input.minutes) };
        set({ plans: [...get().plans, plan] });
        return plan.id;
      },
      updatePlan: (id, patch) =>
        set({
          plans: get().plans.map((p) => (p.id === id ? { ...p, ...patch, minutes: snapTime(patch.minutes ?? p.minutes) } : p)),
        }),
      removePlan: (id) => set({ plans: get().plans.filter((p) => p.id !== id) }),

      duplicate: (id) => {
        const src = get().workouts.find((w) => w.id === id);
        if (!src) return null;
        const now = Date.now();
        const copy: Workout = {
          ...structuredClone(src),
          id: uid(),
          title: `${src.title} (copy)`,
          createdAt: now,
          updatedAt: now,
          timesCompleted: 0,
          lastPlayedAt: null,
          // A copy starts fresh: not a favourite, nothing left to review.
          favorite: false,
          needsReview: false,
        };
        set({ workouts: [copy, ...get().workouts] });
        return copy.id;
      },

      merge: (ids, title) => {
        const parts = ids
          .map((id) => get().workouts.find((w) => w.id === id))
          .filter((w): w is Workout => Boolean(w));
        const merged = mergeWorkouts(parts, { id: uid(), title, now: Date.now(), newId: uid });
        set({ workouts: [merged, ...get().workouts] });
        return merged.id;
      },

      markPlayed: (id, completed) =>
        get().update(id, (w) => ({
          ...w,
          lastPlayedAt: Date.now(),
          timesCompleted: w.timesCompleted + (completed ? 1 : 0),
        })),

      setSettings: (patch) => set({ settings: { ...get().settings, ...patch } }),
    }),
    {
      name: 'wodstash',
      version: 4,
      storage: debouncedJSONStorage(kv),
      // v1 had a single `sound` switch: it now drives the sound effects.
      migrate: (persisted, version) => {
        const p = persisted as { settings?: Partial<Settings> & { sound?: boolean } };
        if (version < 2 && p?.settings) {
          const { sound, ...rest } = p.settings;
          p.settings = { ...rest, sfx: sound ?? true };
        }
        // v3: exercise names lose their "(Left)" / "(Right)"; left-then-right pairs become one each-side move.
        if (version < 3 && Array.isArray((p as { workouts?: Workout[] }).workouts)) {
          const w = p as { workouts: Workout[] };
          w.workouts = w.workouts.map((wk) => ({ ...wk, blocks: wk.blocks.map((b) => ({ ...b, exercises: mergeSides(b.exercises) })) }));
        }
        // v4: the AI summary and the extra how-to fields (load, tempo, muscles, easier/harder,
        // breathing, notes) are gone. A processing card kept the shared text in `summary`.
        if (version < 4 && Array.isArray((p as { workouts?: Workout[] }).workouts)) {
          const w = p as { workouts: (Workout & { summary?: string | null })[] };
          w.workouts = w.workouts.map(({ summary, ...wk }) => ({
            ...wk,
            ...(wk.status !== 'ready' && summary ? { sharedText: summary } : null),
            blocks: wk.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => stripOld(e)) })),
          }));
        }
        return p as unknown as State;
      },
      // Fill in settings added after the user's data was saved.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>;
        return { ...current, ...p, sessions: p.sessions ?? [], settings: { ...DEFAULT_SETTINGS, ...p.settings } };
      },
      partialize: ({ workouts, settings, seeded, introSeen, inbox, plans, sessions }) => ({ workouts, settings, seeded, introSeen, inbox, plans, sessions }),
      onRehydrateStorage: () => (_state, error) => {
        if (error) {
          // Writes stay blocked (lib/persist): the unreadable library is kept, never replaced by an empty one.
          console.warn('wodstash: saved workouts could not be read', error);
          setWritesBlocked(true);
          useStore.setState({ hydrated: true, loadIssue: 'failed' });
          return;
        }
        // Loaded (maybe after the start-up wait gave up on it): saving works again.
        setWritesBlocked(false);
        useStore.setState({ hydrated: true, loadIssue: null });
      },
    },
  ),
);

export const useWorkout = (id: string | undefined) =>
  useStore((s) => (id ? s.workouts.find((w) => w.id === id) : undefined));

/** Drops the how-to fields older imports carried (removed 2026-12-01). */
const OLD_FIELDS = ['load', 'tempo', 'muscles', 'easier', 'harder', 'breathing', 'notes'];
function stripOld(e: Exercise): Exercise {
  return Object.fromEntries(Object.entries(e).filter(([k]) => !OLD_FIELDS.includes(k))) as unknown as Exercise;
}

/** Files of a workout's kept on this phone (streamed posts' covers, coaches' pictures, and its moves' stills). */
function keptFiles(w: Workout): string[] {
  const sources = [w.source, ...w.blocks.map((b) => b.source)];
  return [
    ...sources.map((s) => s?.thumbnailUrl),
    ...sources.map((s) => s?.creator?.avatarUrl),
    ...w.creators.map((c) => c.avatarUrl),
    ...w.blocks.flatMap((b) => b.exercises.map((e) => e.still)),
  ].filter((p): p is string => Boolean(p?.startsWith(LOCAL)));
}
