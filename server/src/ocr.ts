import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * Reads the text printed on the video ("Pulse to Jump Squats  x10", "40s ON / 20s OFF"), so the
 * small model sees what Claude sees in the frames. Uses Tesseract, an open-source OCR engine we
 * can also ship inside the app (no Apple or Google APIs). OCR=off turns it off.
 *
 * Frames are re-grabbed from the video at full width in grey, because the 512px frames sent to
 * Claude make small captions too blurry to read.
 */
const TESSERACT = process.env.TESSERACT_PATH || 'tesseract';
const OCR_WIDTH = Number(process.env.OCR_WIDTH || 1080);
const MAX_CHARS = 4000;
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

/** Keeps lines that look like words or workout numbers, drops OCR noise from textures and logos. */
export function cleanOcrLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => {
      if (l.length < 3 || l.length > 80) return false;
      const letters = (l.match(/[A-Za-z]/g) ?? []).length;
      const digits = (l.match(/\d/g) ?? []).length;
      const usual = (l.match(/[A-Za-z0-9 ×x:/'’&+().,%-]/g) ?? []).length;
      // Real words: 3+ letters in a word of 2+ letters; mostly ordinary characters.
      return (letters >= 3 || (digits >= 1 && letters >= 1)) && /[A-Za-z]{2,}/.test(l) && usual / l.length >= 0.85;
    });
}

/** Text per frame as "12.5s: line | line", skipping frames that repeat the previous one. */
export function formatOcr(perFrame: { t: number; lines: string[] }[]): string | null {
  const out: string[] = [];
  let last = '';
  for (const f of perFrame) {
    const text = f.lines.join(' | ');
    if (!text || text.toLowerCase() === last.toLowerCase()) continue;
    last = text;
    out.push(`${f.t}s: ${text}`);
  }
  const joined = out.join('\n');
  return joined ? joined.slice(0, MAX_CHARS) : null;
}

async function ocrImage(file: string): Promise<string[] | null> {
  // psm 11: sparse text, which suits captions scattered over a video.
  const r = await run(TESSERACT, [file, 'stdout', '--psm', '11', '-l', 'eng'], 30_000);
  if (r.code === -1 && /ENOENT/.test(r.stderr)) return null;
  return r.code === 0 ? cleanOcrLines(r.stdout) : [];
}

/** Text printed on a post's photos (a carousel's pictures), as "Photo 2: line | line". */
export async function readPhotosText(files: string[], dir: string): Promise<string | null> {
  if (process.env.OCR === 'off' || !files.length) return null;
  const out: string[] = [];
  for (const [i, file] of files.entries()) {
    const lines = await ocrImage(path.join(dir, file));
    if (lines === null) return null;
    if (lines.length) out.push(`Photo ${i + 1}: ${lines.join(' | ')}`);
  }
  console.log(`[ocr] read ${out.length} of ${files.length} photos with text`);
  return out.length ? out.join('\n').slice(0, MAX_CHARS) : null;
}

/**
 * On-screen text at each frame time. `video` is the downloaded video in `dir` (null for photo
 * posts, then the frame images themselves are read).
 */
export async function readOnScreenText(frames: { file: string; t: number }[], dir: string, video: string | null): Promise<string | null> {
  if (process.env.OCR === 'off' || !frames.length) return null;
  const perFrame: { t: number; lines: string[] }[] = [];
  for (const [i, frame] of frames.entries()) {
    let file = path.join(dir, frame.file);
    if (video) {
      const big = path.join(dir, `ocr_${i}.png`);
      const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', frame.t.toFixed(2), '-i', path.join(dir, video), '-frames:v', '1', '-vf', `scale='min(${OCR_WIDTH},iw)':-2,format=gray`, big], 30_000);
      if (r.code === 0) file = big;
    }
    const lines = await ocrImage(file);
    if (file.includes(`${path.sep}ocr_`)) await rm(file, { force: true });
    if (lines === null) {
      if (!missingWarned) console.warn('[ocr] tesseract is not installed, so on-screen text is skipped. Install it with: brew install tesseract');
      missingWarned = true;
      return null;
    }
    perFrame.push({ t: frame.t, lines });
  }
  const text = formatOcr(perFrame);
  console.log(`[ocr] read ${text ? text.split('\n').length : 0} of ${frames.length} frames with text`);
  return text;
}
