import { spawn } from 'node:child_process';
import { access, rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * Turns what's said in a video into text with timestamps, so "grab two dumbbells, 12 squats" in a
 * user's own recording reaches the workout writer. Uses whisper.cpp with an open Whisper model
 * that we run ourselves (the same model can ship inside the app later): no Apple or Google speech
 * APIs. TRANSCRIBE=off turns it off. Missing binary or model: logs once and skips.
 *
 *   brew install whisper-cpp
 *   curl -L -o models/ggml-tiny.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin
 */
const WHISPER = process.env.WHISPER_PATH || 'whisper-cli';
const MODEL = path.resolve(process.env.WHISPER_MODEL || './models/ggml-tiny.en.bin');
const MAX_CHARS = 8000;
let missingWarned = false;

function run(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(e) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/** whisper.cpp prints "[00:00:12.480 --> 00:00:15.200]   Twelve squats." per segment. */
export function formatWhisper(raw: string): string | null {
  const out: string[] = [];
  for (const line of raw.split('\n')) {
    const m = line.match(/^\[(\d+):(\d+):(\d+(?:\.\d+)?)\s*-->\s*[^\]]+\]\s*(.*)$/);
    if (!m) continue;
    // Whisper writes sounds as "[Music]", "(upbeat music)", "*breathing*": they aren't words.
    const text = m[4]!.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length < 2 || !/[A-Za-z0-9]/.test(text)) continue;
    const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    out.push(`${Math.round(t * 10) / 10}s: ${text}`);
  }
  // Whisper sometimes loops on silence and repeats one line: keep the first of each run.
  const lines = out.filter((l, i) => l.replace(/^[\d.]+s: /, '') !== out[i - 1]?.replace(/^[\d.]+s: /, ''));
  const text = lines.join('\n').slice(0, MAX_CHARS);
  return text || null;
}

/** The spoken words of a video as "12.5s: text" lines, or null when there's no speech or no Whisper. */
export async function transcribe(video: string, dir: string): Promise<string | null> {
  if (process.env.TRANSCRIBE === 'off') return null;
  try {
    await access(MODEL);
  } catch {
    if (!missingWarned) console.warn(`[transcribe] no Whisper model at ${MODEL}; skipping speech (see src/transcribe.ts)`);
    missingWarned = true;
    return null;
  }
  const wav = path.join(dir, 'audio.wav');
  try {
    // Whisper wants 16 kHz mono PCM.
    const a = await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], 120_000);
    if (a.code !== 0) return null; // no audio track
    const r = await run(WHISPER, ['-m', MODEL, '-f', wav, '-l', process.env.WHISPER_LANG || 'en', '-np'], 300_000);
    if (r.code !== 0) {
      if (!missingWarned) console.warn(`[transcribe] whisper failed (${r.code}): ${r.stderr.slice(-300)}`);
      missingWarned = true;
      return null;
    }
    return formatWhisper(r.stdout);
  } finally {
    await rm(wav, { force: true });
  }
}
