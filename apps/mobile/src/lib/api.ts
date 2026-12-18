import Constants from 'expo-constants';
import { File as PhoneFile, UploadType } from 'expo-file-system';
import { LOCAL, localFileUri } from './local-files';
import type { WorkoutDraft } from './normalize';
import { loadAiKey } from './ai-key';
import { currentSession } from './session';
import { useStore } from './store';
import { isStoreBuild } from './build';

export type ImportStage = 'queued' | 'fetching' | 'reading' | 'watching' | 'structuring' | 'done' | 'failed';

export interface ImportJob {
  id: string;
  status: 'pending' | 'done' | 'failed';
  stage: ImportStage;
  workout?: WorkoutDraft;
  error?: string;
}

export function apiUrl(): string {
  // TestFlight and App Store builds always use the hosted server, whatever an old install saved.
  const override = isStoreBuild ? '' : useStore.getState().settings.apiUrl.trim();
  const fromBuild = (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? '';
  return (override || fromBuild || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
}

export function hasServer(): boolean {
  return apiUrl().length > 0;
}

export function headers(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = process.env.EXPO_PUBLIC_APP_TOKEN;
  if (token) h.Authorization = `Bearer ${token}`;
  // Who's importing: the server takes each conversion from this account's allowance.
  const session = currentSession();
  if (session) h['X-User-Token'] = session;
  return h;
}

/** A server answer that wasn't OK. `code` says why when the server knows ('allowance', 'signed_out'). */
export class ApiError extends Error {
  status: number;
  code: string | null;
  body: Record<string, unknown>;
  constructor(message: string, status: number, code: string | null = null, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/** fetch with a time limit: iOS otherwise waits about a minute on an address that never answers. */
export async function request(url: string, init: RequestInit = {}, ms = 15_000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('The server took too long to answer.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Server error (${res.status})`;
    let body: { error?: string; code?: string } = {};
    try {
      body = (await res.json()) as typeof body;
      if (body.error) message = body.error;
    } catch {}
    throw new ApiError(message, res.status, body.code ?? null, body);
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error('That address answered, but not like a wodstash server.');
  }
}

/** The user lets imports be used, anonymously, to train wodstash's own model (Settings → Help improve imports). */
const sharing = () => useStore.getState().settings.shareImports === true;

export async function startImport(input: { url?: string | null; text?: string | null }): Promise<ImportJob> {
  const base = apiUrl();
  if (!base) throw new Error('No server configured. Add the server address in Settings.');
  // No key is fine when the server runs the local test model; a Claude server answers with
  // "Add your Claude API key in Settings → AI account." and that message is shown as is.
  const key = await loadAiKey();
  return json<ImportJob>(
    await request(`${base}/v1/imports`, { method: 'POST', headers: { ...headers(), ...(key ? { 'X-Anthropic-Key': key } : {}) }, body: JSON.stringify({ ...input, share: sharing() }) }, 30_000),
  );
}

/** A video on the phone: recorded in the app or picked from the library. */
export interface LocalVideo {
  uri: string;
  /** Seconds, when known. */
  duration?: number | null;
}

/**
 * Sends the user's own video (or, with fromJob, reuses the one sent for an earlier import) to be
 * turned into a workout. The server transcribes what's said with its own Whisper model.
 */
export async function startUploadImport(input: { video?: LocalVideo | null; fromJob?: string | null; text?: string | null }): Promise<ImportJob> {
  const base = apiUrl();
  if (!base) throw new Error('No server configured. Add the server address in Settings.');
  const key = await loadAiKey();
  // No Content-Type: the multipart boundary is set by whoever builds the body.
  const { 'Content-Type': _json, ...rest } = headers();
  const sent = { ...rest, ...(key ? { 'X-Anthropic-Key': key } : {}) };
  if (input.video) {
    const ext = input.video.uri.match(/\.(mp4|mov|m4v|3gp|webm)(?:\?|$)/i)?.[1]?.toLowerCase() ?? 'mp4';
    // Sent straight from the file by the system, so a long video never has to fit in memory.
    // (Expo's fetch refuses React Native's { uri, name, type } form parts.)
    const res = await new PhoneFile(input.video.uri).upload(`${base}/v1/imports/upload`, {
      httpMethod: 'POST',
      uploadType: UploadType.MULTIPART,
      fieldName: 'video',
      mimeType: ext === 'mov' ? 'video/quicktime' : `video/${ext}`,
      parameters: input.text ? { text: input.text } : {},
      headers: sent,
    });
    return uploadJson<ImportJob>(res);
  }
  const form = new FormData();
  if (input.fromJob) form.append('fromJob', input.fromJob);
  if (input.text) form.append('text', input.text);
  return json<ImportJob>(await request(`${base}/v1/imports/upload`, { method: 'POST', headers: sent, body: form }, 60_000));
}

/** A file upload's answer, read like json(): an ApiError when the server says no. */
function uploadJson<T>(res: { status: number; body: string }): T {
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(res.body) as Record<string, unknown>;
  } catch {}
  if (res.status < 200 || res.status >= 300) {
    const message = typeof body?.error === 'string' ? body.error : `Server error (${res.status})`;
    throw new ApiError(message, res.status, typeof body?.code === 'string' ? body.code : null, body ?? {});
  }
  if (!body) throw new Error('That address answered, but not like a wodstash server.');
  return body as T;
}

/**
 * A file on the phone as a form part, for small files (its bytes are read into memory). The app's
 * fetch is Expo's, which reads a part through bytes() and refuses a bare { uri, name, type }
 * ("Unsupported FormDataPart implementation"); the uri is kept for React Native's own fetch.
 */
function filePart(uri: string, name: string, type: string): Blob {
  const file = new PhoneFile(uri);
  return { uri, name, type, bytes: () => file.bytes() } as unknown as Blob;
}

/** What the phone hands the server for a post it streams: never the video, only its caption and stills. */
export interface StreamedPostInput {
  /** The post itself (its full address, so the workout can find the video again). */
  url: string;
  caption?: string | null;
  title?: string | null;
  handle?: string | null;
  /** The coach's name as the post shows it, where its page names one (Facebook). */
  creator?: string | null;
  duration?: number | null;
  /** The user's own notes. */
  text?: string | null;
  /** Stills from our own player: JPEG files on the phone with their times in the video. */
  frames?: { uri: string; t: number }[];
  /** Marks: tiny stills several times a second, only for the server to find the camera cuts in. */
  marks?: { uri: string; t: number }[];
  /** A carousel's or photo post's pictures: JPEG files on the phone, in the post's order. */
  photos?: { uri: string }[];
  /** A carousel with several videos played as one: the times the second, third… video start at. */
  itemStarts?: number[];
}

/**
 * Turns a post the phone streams into a workout: the server sees the caption and the stills the phone
 * took, and never fetches the video (POST /v1/imports/stream).
 */
export async function startStreamImport(input: StreamedPostInput): Promise<ImportJob> {
  const base = apiUrl();
  if (!base) throw new Error('No server configured. Add the server address in Settings.');
  const key = await loadAiKey();
  const form = new FormData();
  form.append('url', input.url);
  for (const k of ['caption', 'title', 'handle', 'creator', 'text'] as const) {
    const v = input[k];
    if (v) form.append(k, v);
  }
  if (input.duration) form.append('duration', String(input.duration));
  const frames = input.frames ?? [];
  frames.forEach((f, i) => form.append('frames', filePart(f.uri, `frame_${i}.jpg`, 'image/jpeg')));
  form.append('times', JSON.stringify(frames.map((f) => f.t)));
  const marks = input.marks ?? [];
  marks.forEach((m, i) => form.append('marks', filePart(m.uri, `mark_${i}.jpg`, 'image/jpeg')));
  if (marks.length) form.append('markTimes', JSON.stringify(marks.map((m) => m.t)));
  (input.photos ?? []).forEach((p, i) => form.append('photos', filePart(p.uri, `photo_${i}.jpg`, 'image/jpeg')));
  if (input.itemStarts?.length) form.append('itemStarts', JSON.stringify(input.itemStarts));
  if (sharing()) form.append('share', '1');
  // No Content-Type: fetch sets the multipart boundary itself.
  const { 'Content-Type': _json, ...rest } = headers();
  return json<ImportJob>(await request(`${base}/v1/imports/stream`, { method: 'POST', headers: { ...rest, ...(key ? { 'X-Anthropic-Key': key } : {}) }, body: form }, 2 * 60_000));
}

/**
 * Sends the user's fix of an imported workout, for training wodstash's own model. Anonymous: no
 * account header, no title or notes. Best effort, never throws.
 */
export async function sendCorrection(body: unknown): Promise<void> {
  const base = apiUrl();
  if (!base || !sharing()) return;
  const { 'X-User-Token': _who, ...anonymous } = headers();
  await request(`${base}/v1/dataset/corrections`, { method: 'POST', headers: anonymous, body: JSON.stringify(body) }).catch(() => {});
}

/** Asks the server to verify a key with Anthropic. Returns an error message, or null when it works. */
export async function checkAiKey(key: string): Promise<string | null> {
  const base = apiUrl();
  if (!base) return 'Add the server address below first.';
  try {
    const res = await request(`${base}/v1/check-key`, { method: 'POST', headers: { ...headers(), 'X-Anthropic-Key': key } }, 30_000);
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? `Server error (${res.status})`;
  } catch {
    return 'Can’t reach the server.';
  }
}

export async function getImport(jobId: string): Promise<ImportJob> {
  return json<ImportJob>(await request(`${apiUrl()}/v1/imports/${jobId}`, { headers: headers() }));
}

/** Stops an import whose card was removed. True when it was stopped in time (no AI call, the conversion comes back). */
export async function cancelImport(jobId: string): Promise<boolean> {
  try {
    const res = await json<{ cancelled: boolean }>(await request(`${apiUrl()}/v1/imports/${jobId}`, { method: 'DELETE', headers: headers() }));
    return res.cancelled;
  } catch {
    return false;
  }
}

export async function ping(base: string): Promise<boolean> {
  try {
    const res = await request(`${base.replace(/\/+$/, '')}/health`, {}, 6_000);
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * True when the server imports with its own Claude key (the hosted server: /health says userKeys false),
 * so there's nothing for the user to paste. False when it can't be reached or takes the user's key.
 */
export async function serverHasOwnKey(base = apiUrl()): Promise<boolean> {
  if (!base) return false;
  try {
    const res = await request(`${base.replace(/\/+$/, '')}/health`, {}, 6_000);
    if (!res.ok) return false;
    return ((await res.json()) as { userKeys?: boolean }).userKeys === false;
  } catch {
    return false;
  }
}

/** Media paths from the server are relative; make them absolute. A TikTok stand-in ("tiktok:…") is no address at all. */
export function mediaUrl(path: string | null | undefined): string | null {
  // TikTok's and YouTube's stand-ins: only their official players play those.
  if (!path || /^(tiktok|youtube):/.test(path)) return null;
  // A streamed post's cover still, kept on this phone.
  if (path.startsWith(LOCAL)) return localFileUri(path);
  if (/^(https?|data|file):/.test(path)) return path;
  return `${apiUrl()}${path.startsWith('/') ? '' : '/'}${path}`;
}

export const STAGE_COPY: Record<ImportStage, string> = {
  queued: 'Lining things up',
  fetching: 'Grabbing the video',
  reading: 'Reading the caption',
  watching: 'Watching the moves',
  structuring: 'Writing your workout',
  done: 'Ready!',
  failed: 'Something went wrong',
};

/** The same steps for a video the user filmed or picked: no caption, but what they say is transcribed. */
export const OWN_VIDEO_STAGE_COPY: Record<ImportStage, string> = {
  ...STAGE_COPY,
  fetching: 'Preparing your video',
  reading: 'Listening to what you say',
};

/** A streamed post: the phone sent the caption and its own stills, and the video stays on the post. */
export const STREAM_STAGE_COPY: Record<ImportStage, string> = {
  ...STAGE_COPY,
  fetching: 'Getting the stills',
  watching: 'Reading the stills',
};
