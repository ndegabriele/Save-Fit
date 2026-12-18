import { serve } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { checkKey, MODEL } from './convert.ts';
import { backfillOwners, cancelJob, createJob, DATA_DIR, drain, ENGINE, getJob, isDraining, recoverInterrupted, uploadFromJob } from './jobs.ts';
import { CorrectionBody, recordCorrection } from './dataset.ts';
import { detectPlatform, isHandle, MARKS_DIR, markFile, photoFile, UPLOAD_EXTENSIONS, type StreamedPost } from './media.ts';
import { LOCAL_URL } from './local.ts';
import { AllowanceError, BILLING, charge, publicAccount, refund, type Charge } from './accounts.ts';
import { currentAccount, mountAccountRoutes, USER_HEADER } from './account-routes.ts';
import { mountSyncRoutes } from './sync-routes.ts';
import { mountLegalPages } from './legal.ts';
import { clientIp, correctionLimit, DOWNLOADS, fileLimit, overDailyCap, requestLimit, REQUIRE_ACCOUNT, takeImport, USER_KEYS } from './guard.ts';

const app = new Hono();
const TOKEN = process.env.APP_TOKEN;

app.use('*', cors({ origin: process.env.CORS_ORIGIN || '*', allowHeaders: ['Content-Type', 'Authorization', 'X-Anthropic-Key', USER_HEADER], allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] }));

app.get('/health', (c) => c.json({ ok: true, engine: ENGINE, userKeys: USER_KEYS }));

// Privacy policy and support pages for the App Store listing (see src/legal.ts).
mountLegalPages(app);

// Optional shared-secret auth for the API (media stays public so the video player can stream it).
app.use('/v1/*', async (c, next) => {
  const limit = c.req.path.startsWith('/v1/sync/files/') ? fileLimit : requestLimit;
  if (!limit.take(clientIp(c))) return c.json({ error: 'Too many requests. Wait a moment and try again.', code: 'rate_limited' }, 429);
  if (TOKEN && c.req.header('Authorization') !== `Bearer ${TOKEN}`) return c.json({ error: 'Unauthorized' }, 401);
  await next();
});

mountAccountRoutes(app);
mountSyncRoutes(app);

/**
 * Checks an import may start, then takes one conversion from the caller's allowance (or bought credits).
 * Returns a Response when it can't go ahead. Older builds without an account still work while BILLING
 * and REQUIRE_ACCOUNT are off.
 */
async function chargeImport(c: Context): Promise<Charge | Response | null> {
  // A deploy is under way: the running imports are finishing and a new machine takes over in a moment.
  if (isDraining()) return c.json({ error: 'wodstash is updating. Try again in a minute.', code: 'busy' }, 503);
  const account = await currentAccount(c);
  if (!account && (BILLING || REQUIRE_ACCOUNT)) return c.json({ error: 'Your session ended. Reopen wodstash and try again.', code: 'signed_out' }, 401);
  const limited = takeImport(account ? `a:${account.id}` : `ip:${clientIp(c)}`);
  if (limited) return c.json({ error: limited, code: 'rate_limited' }, 429);
  if (!userKey(c.req.header('X-Anthropic-Key')) && (await overDailyCap()))
    return c.json({ error: 'wodstash is very busy right now. Try again in a few hours.', code: 'busy' }, 503);
  if (!account) return null;
  try {
    return await charge(account);
  } catch (e) {
    if (e instanceof AllowanceError) return c.json({ error: e.message, code: e.code, account: publicAccount(account) }, 402);
    throw e;
  }
}

/** Without a user's key, the server's own must be set. */
function noKey(c: Context, apiKey: string | null): Response | null {
  if (ENGINE !== 'claude' || apiKey || process.env.ANTHROPIC_API_KEY) return null;
  if (!USER_KEYS) {
    console.error('[config] ANTHROPIC_API_KEY is not set, so imports can’t run.');
    return c.json({ error: 'Imports aren’t available right now. Try again later.' }, 503);
  }
  return c.json({ error: 'Add your Claude API key in Settings → AI account.' }, 400);
}

const ImportBody = z.object({
  url: z.string().url().max(2048).nullish(),
  text: z.string().max(10_000).nullish(),
  /** The user agreed to share this import, anonymously, for training. */
  share: z.boolean().optional(),
});

app.post('/v1/imports', async (c) => {
  const parsed = ImportBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Send a valid "url" and/or "text".' }, 400);
  const { url, text, share } = parsed.data;
  if (!url && !text?.trim()) return c.json({ error: 'Send a link or some text.' }, 400);
  if (url && !/^https?:/i.test(url)) return c.json({ error: 'Only http(s) links are supported.' }, 400);
  // The phone streams posts now (/v1/imports/stream); a hosted server never downloads them.
  if (url && !DOWNLOADS) return c.json({ error: 'Update wodstash to import this link.', code: 'update_app' }, 410);
  const apiKey = userKey(c.req.header('X-Anthropic-Key'));
  const missing = noKey(c, apiKey);
  if (missing) return missing;
  const paid = await chargeImport(c);
  if (paid instanceof Response) return paid;
  const job = await createJob(url ?? null, text?.trim() || null, apiKey, null, paid, null, share === true).catch(async (e) => {
    await refund(paid);
    throw e;
  });
  return c.json(publicJob(job), 202);
});

const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 300);

/**
 * The user's own video (recorded in the app or picked from their library), as multipart form data:
 * "video" (the file) and optional "text" (their notes). "fromJob" instead of a file reuses the video
 * of an earlier import, for trying a failed one again.
 */
app.post('/v1/imports/upload', async (c) => {
  // The whole form is read into memory, so refuse an oversized video before reading it.
  const declared = Number(c.req.header('Content-Length'));
  if (Number.isFinite(declared) && declared > (MAX_UPLOAD_MB + 1) * 1024 * 1024)
    return c.json({ error: `That video is too big (over ${MAX_UPLOAD_MB} MB). Try a shorter one.` }, 413);
  const body = await c.req.parseBody().catch(() => null);
  if (!body) return c.json({ error: 'Send the video as form data.' }, 400);
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 10_000) || null : null;
  const apiKey = userKey(c.req.header('X-Anthropic-Key'));
  const missing = noKey(c, apiKey);
  if (missing) return missing;
  let upload: Awaited<ReturnType<typeof uploadFromJob>> = null;
  const video = body.video;
  if (video instanceof File) {
    const ext = path.extname(video.name || '').toLowerCase() || '.mp4';
    if (!UPLOAD_EXTENSIONS.includes(ext)) return c.json({ error: 'That file isn’t a video wodstash can read.' }, 400);
    if (video.size > MAX_UPLOAD_MB * 1024 * 1024) return c.json({ error: `That video is too big (over ${MAX_UPLOAD_MB} MB). Try a shorter one.` }, 413);
    const name = `upload${ext}`;
    const bytes = Buffer.from(await video.arrayBuffer());
    upload = { name, write: (dir) => writeFile(path.join(dir, name), bytes) };
  } else if (typeof body.fromJob === 'string') {
    const earlier = await getJob(body.fromJob);
    upload = earlier && (await ownsJob(c, earlier)) ? await uploadFromJob(body.fromJob) : null;
    if (!upload) return c.json({ error: 'That video is no longer on the server. Add it again.' }, 404);
  } else {
    return c.json({ error: 'No video was sent.' }, 400);
  }
  const paid = await chargeImport(c);
  if (paid instanceof Response) return paid;
  const job = await createJob(null, text, apiKey, upload, paid).catch(async (e) => {
    await refund(paid);
    throw e;
  });
  return c.json(publicJob(job), 202);
});

const MAX_STREAM_FRAMES = Number(process.env.MAX_STREAM_FRAMES || 40);
const MAX_FRAME_BYTES = 2 * 1024 * 1024;
/** Marks: tiny stills, several a second, only for finding where the video cuts (never sent to Claude). */
const MAX_STREAM_MARKS = Number(process.env.MAX_STREAM_MARKS || 400);
const MAX_MARK_BYTES = 64 * 1024;
/** A carousel's or photo post's pictures (Instagram allows 20, TikTok 35: the first 20 are plenty). */
const MAX_STREAM_PHOTOS = Number(process.env.MAX_STREAM_PHOTOS || 20);
const isJpeg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8;
/** A JSON list of times in the video (of `count` times, when given), or null when it isn't one. */
const timesOf = (raw: string, count?: number): number[] | null => {
  let times: unknown;
  try {
    times = JSON.parse(raw || '[]');
  } catch {
    return null;
  }
  if (!Array.isArray(times) || (count !== undefined && times.length !== count) || times.some((t) => typeof t !== 'number' || !Number.isFinite(t) || t < 0)) return null;
  return times as number[];
};

/**
 * A post the phone streams instead of the server downloading it, as form data: "url" (the post),
 * "caption", "title", "handle", "duration", "text" (the user's notes), and stills the phone took from
 * its own player ("frames", JPEG files, with their times in the video as a JSON array in "times").
 * Marks ("marks" + "markTimes") are tiny stills for finding the camera cuts. A carousel or photo post
 * also sends its pictures ("photos", JPEG, in order), and a carousel with several videos the times the
 * second, third… video start at in the one timeline its stills use ("itemStarts", a JSON array).
 * The server never fetches the video, and deletes everything the phone sent once the workout is written,
 * except, when the user shares the import ("share": "1"), a copy of the stills for training the in-app model.
 */
app.post('/v1/imports/stream', async (c) => {
  const body = await c.req.parseBody({ all: true }).catch(() => null);
  if (!body) return c.json({ error: 'Send the post as form data.' }, 400);
  const field = (k: string) => (typeof body[k] === 'string' ? (body[k] as string).trim() : '');
  const url = field('url');
  if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 2048) return c.json({ error: 'Send the post’s link.' }, 400);
  const files = ([] as unknown[]).concat(body.frames ?? []).filter((f): f is File => f instanceof File);
  if (files.length > MAX_STREAM_FRAMES) return c.json({ error: `Send at most ${MAX_STREAM_FRAMES} stills.` }, 400);
  if (files.some((f) => f.size > MAX_FRAME_BYTES)) return c.json({ error: 'A still is too big.' }, 413);
  const times = timesOf(field('times'), files.length);
  if (!times) return c.json({ error: 'Each still needs its time in the video.' }, 400);
  const markFiles = ([] as unknown[]).concat(body.marks ?? []).filter((f): f is File => f instanceof File);
  if (markFiles.length > MAX_STREAM_MARKS) return c.json({ error: `Send at most ${MAX_STREAM_MARKS} marks.` }, 400);
  if (markFiles.some((f) => f.size > MAX_MARK_BYTES)) return c.json({ error: 'A mark is too big.' }, 413);
  const markTimes = timesOf(field('markTimes'), markFiles.length);
  if (!markTimes) return c.json({ error: 'Each mark needs its time in the video.' }, 400);
  const photoFiles = ([] as unknown[]).concat(body.photos ?? []).filter((f): f is File => f instanceof File);
  if (photoFiles.length > MAX_STREAM_PHOTOS) return c.json({ error: `Send at most ${MAX_STREAM_PHOTOS} photos.` }, 400);
  if (photoFiles.some((f) => f.size > MAX_FRAME_BYTES)) return c.json({ error: 'A photo is too big.' }, 413);
  const starts = timesOf(field('itemStarts'));
  if (!starts || starts.length > MAX_STREAM_PHOTOS) return c.json({ error: 'Send the times the carousel’s videos start at as a list.' }, 400);
  const bytes = await Promise.all(files.map(async (f) => Buffer.from(await f.arrayBuffer())));
  // JPEG only: the stills go to Claude as image/jpeg.
  if (!bytes.every(isJpeg)) return c.json({ error: 'Stills must be JPEG images.' }, 400);
  const markBytes = await Promise.all(markFiles.map(async (f) => Buffer.from(await f.arrayBuffer())));
  if (!markBytes.every(isJpeg)) return c.json({ error: 'Marks must be JPEG images.' }, 400);
  const photoBytes = await Promise.all(photoFiles.map(async (f) => Buffer.from(await f.arrayBuffer())));
  if (!photoBytes.every(isJpeg)) return c.json({ error: 'Photos must be JPEG images.' }, 400);
  // In time order, the order ffmpeg reads them in.
  const marks = markTimes.map((t, i) => ({ t: Math.round(t * 100) / 100, bytes: markBytes[i]! })).sort((a, b) => a.t - b.t);
  const caption = field('caption').slice(0, 10_000) || null;
  const text = field('text').slice(0, 10_000) || null;
  if (!caption && !text && !files.length && !photoFiles.length) return c.json({ error: 'Send the caption or some stills.' }, 400);
  const apiKey = userKey(c.req.header('X-Anthropic-Key'));
  const missing = noKey(c, apiKey);
  if (missing) return missing;
  const duration = Number(field('duration'));
  const handle = field('handle').replace(/^@/, '');
  const frames = times.map((t, i) => ({ file: `frame_${String(i).padStart(3, '0')}.jpg`, t: Math.round(t * 10) / 10 }));
  const post: StreamedPost = {
    platform: detectPlatform(url),
    caption,
    title: field('title').slice(0, 500) || null,
    handle: handle && isHandle(handle) ? handle : null,
    creator: field('creator').replace(/\s+/g, ' ').slice(0, 120) || null,
    duration: Number.isFinite(duration) && duration > 0 ? duration : null,
    frames,
    marks: marks.length ? marks.map((m) => m.t) : undefined,
    photos: photoBytes.length ? photoBytes.map((_, i) => photoFile(i)) : undefined,
    itemStarts: starts.length ? [...starts].sort((a, b) => a - b) : undefined,
  };
  const write = async (dir: string) => {
    await Promise.all(frames.map((f, i) => writeFile(path.join(dir, f.file), bytes[i]!)));
    await Promise.all(photoBytes.map((b, i) => writeFile(path.join(dir, photoFile(i)), b)));
    if (marks.length) {
      await mkdir(path.join(dir, MARKS_DIR), { recursive: true });
      await Promise.all(marks.map((m, i) => writeFile(path.join(dir, markFile(i)), m.bytes)));
    }
  };
  const paid = await chargeImport(c);
  if (paid instanceof Response) return paid;
  const job = await createJob(url, text, apiKey, null, paid, { post, write }, field('share') === '1').catch(async (e) => {
    await refund(paid);
    throw e;
  });
  return c.json(publicJob(job), 202);
});

/**
 * A user's fix of an imported workout, for training the in-app model. Anonymous: the app sends it
 * without the account header, and nothing here reads the account or keeps the IP address.
 */
app.post('/v1/dataset/corrections', async (c) => {
  if (!correctionLimit.take(clientIp(c))) return c.json({ error: 'Too many requests.', code: 'rate_limited' }, 429);
  const parsed = CorrectionBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Send a valid workout.' }, 400);
  const saved = await recordCorrection(DATA_DIR, parsed.data);
  return c.json({ ok: saved }, saved ? 201 : 202);
});

// Checks a user's key without storing it.
app.post('/v1/check-key', async (c) => {
  if (!USER_KEYS) return c.json({ error: 'This server uses its own key.' }, 404);
  const apiKey = userKey(c.req.header('X-Anthropic-Key'));
  if (!apiKey) return c.json({ error: 'No key sent.' }, 400);
  try {
    await checkKey(apiKey);
    return c.json({ ok: true });
  } catch (e) {
    const status = (e as { status?: number }).status;
    return c.json({ error: status === 401 ? 'That key was rejected by Anthropic.' : 'Couldn’t check the key right now.' }, status === 401 ? 401 : 502);
  }
});

/** On a locked-down server an import is only visible to the account that started it. */
async function ownsJob(c: Context, job: { charge?: Charge | null }): Promise<boolean> {
  const owner = job.charge?.accountId;
  if (!owner || !(BILLING || REQUIRE_ACCOUNT)) return true;
  return (await currentAccount(c))?.id === owner;
}

app.get('/v1/imports/:id', async (c) => {
  const job = await getJob(c.req.param('id'));
  if (!job || !(await ownsJob(c, job))) return c.json({ error: 'Import not found' }, 404);
  return c.json(publicJob(job));
});

// The person removed an import's card: stop it if the AI hasn't been asked yet (then it's refunded).
app.delete('/v1/imports/:id', async (c) => {
  const job = await getJob(c.req.param('id'));
  if (!job || !(await ownsJob(c, job))) return c.json({ error: 'Import not found' }, 404);
  return c.json({ cancelled: cancelJob(job.id) });
});

function userKey(raw: string | undefined): string | null {
  if (!USER_KEYS) return null;
  const key = raw?.trim();
  return key && /^sk-ant-[\w-]{20,300}$/.test(key) ? key : null;
}

const TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

// Serves downloaded videos and thumbnails, with HTTP range support for video players.
app.get('/media/:id/:file', async (c) => {
  const { id, file } = c.req.param();
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[\w.-]+$/.test(file) || file.endsWith('.json')) return c.notFound();
  const full = path.join(DATA_DIR, 'jobs', id, file);
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) return c.notFound();
  const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const range = c.req.header('Range')?.match(/bytes=(\d*)-(\d*)/);
  // The random job id in the address is what keeps a person's own video private, so it's never stored by
  // shared caches or proxies (private), never sent on as a referrer and never indexed. Deleting the
  // import or the account deletes the file, and the address stops working.
  const headers: Record<string, string> = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  };
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1;
    if (start >= info.size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${info.size}` } });
    const stream = Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream;
    return new Response(stream, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${info.size}`, 'Content-Length': String(end - start + 1) } });
  }
  const stream = Readable.toWeb(createReadStream(full)) as ReadableStream;
  return new Response(stream, { headers: { ...headers, 'Content-Length': String(info.size) } });
});

function publicJob(job: Awaited<ReturnType<typeof getJob>> & object) {
  return { id: job.id, status: job.status, stage: job.stage, workout: job.workout, error: job.error };
}

const port = Number(process.env.PORT || 8787);
/** How long a shutdown waits for running imports. Keep it under fly.toml's kill_timeout. */
const DRAIN_MS = Number(process.env.DRAIN_SECONDS || 100) * 1000;

// Tests import the app without starting a server.
if (process.env.NODE_TEST_CONTEXT == null) {
  // A stray rejected promise is logged instead of taking down every import on the machine.
  process.on('unhandledRejection', (e) => console.error('[crash] unhandled rejection:', e));
  process.on('uncaughtException', (e) => {
    console.error('[crash] uncaught exception:', e);
    process.exit(1);
  });
  await recoverInterrupted();
  await backfillOwners();
  const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, () => console.log(`wodstash server on http://0.0.0.0:${port} (${ENGINE === 'local' ? `local model at ${LOCAL_URL}` : `model ${MODEL}`})`));
  // Fly stops a machine with SIGINT (kill_signal) on deploys and restarts: finish the running imports first.
  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[server] ${signal}: finishing running imports before stopping`);
    const left = await drain(DRAIN_MS);
    if (left) console.warn(`[server] stopping with ${left} import(s) unfinished; they're refunded on the next start.`);
    server.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop('SIGINT'));
  process.on('SIGTERM', () => void stop('SIGTERM'));
}

export default app;
