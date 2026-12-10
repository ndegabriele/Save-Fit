import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { requireOptionalNativeModule, type NativeModule } from 'expo';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { useStore } from './store';

/**
 * Workout audio, in two layers the user controls separately (Settings → During workouts):
 *  - SFX: soft tick on each of the last 5 seconds, a chime when a move starts, a chime at the finish.
 *  - Coach voice: a calm "5, 4, 3, 2, 1" (ElevenLabs voice "Douglas").
 *
 * Staying in sync: the last 5 seconds are two pre-timed 5 s tracks (voice, ticks) with every
 * count on an exact second, started once together. The counts can't drift from each other,
 * and starting one track is far more punctual than starting five clips.
 * Players download their file first (in Expo Go assets otherwise stream from the dev server)
 * and keep the audio session open between sounds, so iOS doesn't spin it up again each time.
 * When the coach speaks, the ticks play a little quieter (DUCK).
 *
 * Phones take a moment, and not always the same moment, between play() and sound coming out
 * (more with Bluetooth, or while voice commands have the mic open). So the player doesn't trust
 * its own clock for the last 5 seconds: it reads where the track actually is (countdown.position)
 * and shows the number the coach is saying.
 */

export type Sfx = 'tick' | 'go' | 'done';

const SFX: Record<Sfx, number> = {
  tick: require('../../assets/sounds/tick.wav'),
  go: require('../../assets/sounds/go.wav'),
  done: require('../../assets/sounds/done.wav'),
};

/** The coaches the user can pick in Settings (ElevenLabs voices "Douglas" and "Laurel"). */
export type Coach = 'noah' | 'samantha';
export const COACHES: { id: Coach; name: string }[] = [
  { id: 'noah', name: 'Noah' },
  { id: 'samantha', name: 'Samantha' },
];

/**
 * What the last 5 seconds sound like.
 *  - count: a move running out; the coach says 5, 4, 3, 2, 1 over the ticks.
 *  - readySet: before a move starts (get-ready, rest), ticks from 5, "ready" on 2 and "set" on 1;
 *    the start beep at zero is the "go".
 */
export type CountdownKind = 'count' | 'readySet';

const VOICE_TRACKS: Record<Coach, Record<CountdownKind, number>> = {
  noah: {
    count: require('../../assets/sounds/coach-noah-count.wav'),
    readySet: require('../../assets/sounds/coach-noah-readyset.wav'),
  },
  samantha: {
    count: require('../../assets/sounds/coach-samantha-count.wav'),
    readySet: require('../../assets/sounds/coach-samantha-readyset.wav'),
  },
};

/** The coach's "go", said with the start beep when a countdown hands over to a move. */
const VOICE_GO: Record<Coach, number> = {
  noah: require('../../assets/sounds/coach-noah-go.wav'),
  samantha: require('../../assets/sounds/coach-samantha-go.wav'),
};

/** The coach's "rest", said as a rest period starts. */
const VOICE_REST: Record<Coach, number> = {
  noah: require('../../assets/sounds/coach-noah-rest.wav'),
  samantha: require('../../assets/sounds/coach-samantha-rest.wav'),
};

const TICK_TRACKS: Record<CountdownKind | 'readySetSolo', number> = {
  count: require('../../assets/sounds/countdown-tick.wav'),
  // Same ticks, the last two already softened to sit under "ready, set".
  readySet: require('../../assets/sounds/readyset-tick.wav'),
  readySetSolo: require('../../assets/sounds/countdown-tick.wav'),
};

/** Length of the countdown tracks: they cover the last this-many seconds of a timer. */
export const COUNTDOWN_SEC = 5;

/** How loud the ticks play under the coach's voice (fraction of the SFX volume). */
const DUCK = 0.55;

let audioReady = false;
async function ensureAudio() {
  if (audioReady) return;
  audioReady = true;
  await applyAudioMode();
}

/**
 * The app's one audio setup: plain media playback (the phone's media volume, through the speaker),
 * playing in silent mode and in the background mid-workout, mixed with whatever else is playing.
 * Mixing, not ducking: a ducking session that stays active (the background keep-alive keeps it
 * active for the whole workout) holds other apps' sound down for as long as the app is open.
 */
async function applyAudioMode() {
  try {
    await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers', shouldPlayInBackground: true, allowsRecording: false });
  } catch {}
}

/**
 * Put the media setup back after something else changed it: voice commands switch iOS to
 * record-and-play while they listen, which iOS treats like a call (call volume, quieter sound in
 * every app) until the setup is changed back.
 */
export function restoreAudioMode() {
  audioReady = true;
  void applyAudioMode();
}

/** Players rewind themselves when they finish, so starting one never waits on a seek. */
function load(source: number) {
  const p = createAudioPlayer(source, { downloadFirst: true, keepAudioSessionActive: true });
  p.addListener('playbackStatusUpdate', (s) => {
    if (s.didJustFinish) {
      p.pause();
      void p.seekTo(0);
    }
  });
  return p;
}

/** Each player's latest start request; a newer request or a stop cancels an older one. */
const requests = new WeakMap<AudioPlayer, number>();
let requestSeq = 0;

/**
 * Start `p` at `at` seconds, seeking only when it isn't already there.
 * If its file hasn't finished loading (first use, or right after the app opens), wait for it and
 * then join at the point the audio should have reached by now, so it stays on the beat.
 */
function startAt(p: AudioPlayer, volume: number, at = 0) {
  const id = ++requestSeq;
  requests.set(p, id);
  const askedAt = Date.now();
  const go = () => {
    if (requests.get(p) !== id) return;
    try {
      p.volume = Math.max(0, Math.min(1, volume));
      const target = at + (Date.now() - askedAt) / 1000;
      if (p.playing || Math.abs(p.currentTime - target) > 0.02) {
        if (p.playing) p.pause();
        void p.seekTo(target).then(() => requests.get(p) === id && p.play());
      } else {
        p.play();
      }
    } catch {}
  };
  if (p.isLoaded) return go();
  const sub = p.addListener('playbackStatusUpdate', (st) => {
    if (!st.isLoaded) return;
    sub.remove();
    go();
  });
  // Give up after 3 s (a sound that never loads shouldn't fire late into the next move).
  setTimeout(() => {
    sub.remove();
    if (requests.get(p) === id && !p.playing) requests.delete(p);
  }, 3000);
}

/** Cancel any pending start and stop `p`, rewound for next time. */
function halt(p: AudioPlayer) {
  requests.delete(p);
  try {
    if (p.playing) p.pause();
    void p.seekTo(0);
  } catch {}
}

/** Sounds switched off for the current workout (the Live Activity's speaker button). */
let workoutMuted = false;
export function setWorkoutMuted(muted: boolean) {
  workoutMuted = muted;
  if (muted) countdown.stop();
}

const settings = () => {
  const s = useStore.getState().settings;
  return workoutMuted ? { ...s, sfx: false, voice: false } : s;
};

const sfxPlayers: Partial<Record<Sfx, AudioPlayer>> = {};
const sfxPlayer = (k: Sfx) => (sfxPlayers[k] ??= load(SFX[k]));
const trackPlayers = new Map<number, AudioPlayer>();
const trackPlayer = (source: number) => {
  let p = trackPlayers.get(source);
  if (!p) trackPlayers.set(source, (p = load(source)));
  return p;
};

/** Set the audio session up front: changing it later can interrupt videos that are already playing. */
export function prepareAudioSession() {
  void ensureAudio();
}

/** Create every player up front (and fetch its file) so the first cue of a workout is on time. */
export function preloadAudio() {
  void ensureAudio();
  try {
    (Object.keys(SFX) as Sfx[]).forEach(sfxPlayer);
    const coach = settings().coach;
    Object.values(VOICE_TRACKS[coach] ?? VOICE_TRACKS.noah).forEach(trackPlayer);
    trackPlayer(VOICE_GO[coach] ?? VOICE_GO.noah);
    trackPlayer(VOICE_REST[coach] ?? VOICE_REST.noah);
    Object.values(TICK_TRACKS).forEach(trackPlayer);
  } catch {}
}

/** Play a one-off sound effect. */
export function play(sound: Sfx) {
  const s = settings();
  if (!s.sfx || s.sfxVolume <= 0) return;
  void ensureAudio();
  try {
    startAt(sfxPlayer(sound), s.sfxVolume);
  } catch {}
}

/** The coach says one word (when the coach voice is on). */
function say(words: Record<Coach, number>) {
  const s = settings();
  if (!s.voice || s.voiceVolume <= 0) return;
  void ensureAudio();
  try {
    startAt(trackPlayer(words[s.coach] ?? words.noah), s.voiceVolume);
  } catch {}
}

/** The coach says "go". */
export const sayGo = () => say(VOICE_GO);

/** The coach says "rest". */
export const sayRest = () => say(VOICE_REST);

/** The last-5-seconds countdown (voice and ticks). */
let active: AudioPlayer | null = null;
let playing: AudioPlayer[] = [];

export const countdown = {
  /** Whether a countdown track will play at all (voice or ticks switched on). */
  enabled(): boolean {
    const s = settings();
    return (s.voice && s.voiceVolume > 0) || (s.sfx && s.sfxVolume > 0);
  },
  /**
   * Seconds into the 5 s track that's playing now (0 = "five" starts), or null when no countdown
   * audio is playing (sound off, or not started yet).
   */
  position(): number | null {
    try {
      return active?.playing ? active.currentTime : null;
    } catch {
      return null;
    }
  },
  /** Start with `secondsLeft` on the timer (5 = from the top; less = joins part way through). */
  start(secondsLeft: number, kind: CountdownKind = 'count') {
    const s = settings();
    const voiceOn = s.voice && s.voiceVolume > 0;
    const tickOn = s.sfx && s.sfxVolume > 0;
    if (!voiceOn && !tickOn) return;
    void ensureAudio();
    const at = Math.max(0, COUNTDOWN_SEC - secondsLeft);
    try {
      const voice = trackPlayer((VOICE_TRACKS[s.coach] ?? VOICE_TRACKS.noah)[kind]);
      // "count": the whole tick track is ducked under the voice. "readySet": only the last two
      // ticks sit under speech, and that's baked into the track.
      const tickSource = kind === 'count' ? TICK_TRACKS.count : voiceOn ? TICK_TRACKS.readySet : TICK_TRACKS.readySetSolo;
      const tick = trackPlayer(tickSource);
      if (voiceOn) startAt(voice, s.voiceVolume, at);
      if (tickOn) startAt(tick, s.sfxVolume * (voiceOn && kind === 'count' ? DUCK : 1), at);
      active = voiceOn ? voice : tick;
      playing = voiceOn && tickOn ? [voice, tick] : [active];
    } catch {}
  },
  stop() {
    active = null;
    const was = playing;
    playing = [];
    // Rewind now, so the next countdown starts without waiting on a seek.
    for (const p of was) if (p) halt(p);
  },
};

/**
 * Keeps the workout clock running while the app is in the background (Lock Screen, another app).
 * iOS freezes a backgrounded app within seconds unless it's playing audio, so during a workout a
 * second of silence loops quietly. The player's timers, cues and the Live Activity then stay live,
 * the way interval-timer apps work. It's silent and mixes with other apps, so it never changes their sound.
 */
let silence: AudioPlayer | null = null;
/** The wodstash build's own native silent loop (modules/workout-activity); missing in Expo Go. */
const nativeLoop =
  Platform.OS === 'ios' ? requireOptionalNativeModule<NativeModule & { setKeepAlive?: (on: boolean) => Promise<void> }>('WorkoutActivity') : null;
export const keepAlive = {
  start() {
    void ensureAudio();
    if (nativeLoop?.setKeepAlive) {
      nativeLoop.setKeepAlive(true).catch(() => {});
      return;
    }
    try {
      silence ??= createAudioPlayer(require('../../assets/sounds/silence.wav'), { keepAudioSessionActive: true });
      silence.loop = true;
      silence.volume = 1;
      // Always play(): after a call iOS has stopped it, even if `playing` still says true.
      silence.play();
    } catch {}
  },
  stop() {
    nativeLoop?.setKeepAlive?.(false).catch(() => {});
    try {
      if (silence?.playing) silence.pause();
    } catch {}
  },
};

/**
 * The intro slides' sounds: a soft tap, the hearts' pop (scripts/build-intro-sounds.py), the app's
 * own done chime and go beep, and Samantha's count with its ticks and her "go".
 * Bleeps follow the sound-effects switch and volume; the count follows the coach-voice switch.
 */
const INTRO_SOUNDS = {
  tick: require('../../assets/sounds/tick.wav'),
  go: require('../../assets/sounds/go.wav'),
  done: require('../../assets/sounds/done.wav'),
  tap: require('../../assets/sounds/intro-tap.wav'),
  pop: require('../../assets/sounds/intro-pop.wav'),
  countTicks: require('../../assets/sounds/countdown-tick.wav'),
} as const;
const INTRO_VOICES = {
  count: require('../../assets/sounds/coach-samantha-count.wav'),
  sayGo: require('../../assets/sounds/coach-samantha-go.wav'),
} as const;
export type IntroSound = keyof typeof INTRO_SOUNDS | keyof typeof INTRO_VOICES;

export const introSound = {
  /** Load every intro sound before the first slide starts, so the first beat isn't late. */
  preload() {
    void ensureAudio();
    try {
      [...Object.values(INTRO_SOUNDS), ...Object.values(INTRO_VOICES)].forEach(trackPlayer);
    } catch {}
  },
  /** `at`: seconds into the sound (the count from "three" starts 2 s in). */
  play(k: IntroSound, gain = 1, at = 0) {
    const s = settings();
    const voice = k in INTRO_VOICES;
    if (voice ? !s.voice || s.voiceVolume <= 0 : !s.sfx || s.sfxVolume <= 0) return;
    const p = trackPlayer(voice ? INTRO_VOICES[k as keyof typeof INTRO_VOICES] : INTRO_SOUNDS[k as keyof typeof INTRO_SOUNDS]);
    // A sound that isn't ready yet is skipped rather than played late, out of step with its motion.
    if (!p.isLoaded) return;
    try {
      startAt(p, (voice ? s.voiceVolume : s.sfxVolume) * gain, at);
    } catch {}
  },
  /** Stop everything (the intro closing mid-slide). */
  stop() {
    [...Object.values(INTRO_SOUNDS), ...Object.values(INTRO_VOICES)].forEach((src) => {
      const p = trackPlayers.get(src);
      if (p) halt(p);
    });
  },
};

/** Settings previews. */
export const preview = {
  sfx() {
    play('tick');
  },
  /** The chosen coach saying "three, two, one". */
  voice() {
    const s = settings();
    if (!s.voice || s.voiceVolume <= 0) return;
    void ensureAudio();
    try {
      const voice = trackPlayer((VOICE_TRACKS[s.coach] ?? VOICE_TRACKS.noah).count);
      startAt(voice, s.voiceVolume, 2);
      setTimeout(() => {
        if (voice.playing) {
          voice.pause();
          void voice.seekTo(0);
        }
      }, 2800);
    } catch {}
  },
};

export const haptic = {
  tap() {
    if (settings().haptics) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  },
  firm() {
    if (settings().haptics) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  },
  success() {
    if (settings().haptics) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  },
  select() {
    if (settings().haptics) void Haptics.selectionAsync();
  },
};
