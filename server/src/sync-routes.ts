import type { Context, Hono } from 'hono';
import { currentAccount } from './account-routes.ts';
import type { Account } from './accounts.ts';
import { getFile, MAX_FILE_BYTES, parseChanges, pullChanges, pushChanges, putFile, SyncError, validFileName } from './sync.ts';

/** Sync is for accounts signed in with Apple: an anonymous account lives on one phone only. */
async function syncAccount(c: Context): Promise<Account | Response> {
  const a = await currentAccount(c);
  if (!a) return c.json({ error: 'Signed out', code: 'signed_out' }, 401);
  if (!a.appleSub) return c.json({ error: 'Sign in to sync your workouts.', code: 'not_signed_in' }, 403);
  return a;
}

function fail(c: Context, e: unknown) {
  if (e instanceof SyncError) return c.json({ error: e.message }, e.status);
  throw e;
}

export function mountSyncRoutes(app: Hono) {
  /**
   * One round of sync: the phone sends what changed on it since its last sync and the last revision it
   * saw; the answer has everything that changed elsewhere since then (a page at a time: `more`).
   */
  app.post('/v1/sync', async (c) => {
    const a = await syncAccount(c);
    if (a instanceof Response) return a;
    const body = (await c.req.json().catch(() => null)) as { since?: unknown; changes?: unknown } | null;
    const since = typeof body?.since === 'number' && body.since >= 0 ? Math.floor(body.since) : 0;
    try {
      const changes = body?.changes === undefined ? [] : parseChanges(body);
      const { newer } = pushChanges(a.id, changes);
      const pulled = pullChanges(a.id, since);
      // The phone already has what it just sent; only send back what it doesn't.
      const sent = new Map(changes.map((ch) => [`${ch.kind}:${ch.id}`, ch]));
      const rejected = new Set(newer.map((n) => `${n.kind}:${n.id}`));
      const out = pulled.changes.filter((ch) => {
        const k = `${ch.kind}:${ch.id}`;
        return !sent.has(k) || rejected.has(k);
      });
      for (const n of newer) if (!out.some((ch) => ch.kind === n.kind && ch.id === n.id)) out.push(n);
      return c.json({ changes: out, cursor: pulled.cursor, more: pulled.more });
    } catch (e) {
      return fail(c, e);
    }
  });

  // Pictures kept on a phone, so the account's other phones can show them. Private to the account.
  app.put('/v1/sync/files/:folder/:name', async (c) => {
    const a = await syncAccount(c);
    if (a instanceof Response) return a;
    const name = `${c.req.param('folder')}/${c.req.param('name')}`;
    if (!validFileName(name)) return c.json({ error: 'Bad file name.' }, 400);
    if (Number(c.req.header('Content-Length') || 0) > MAX_FILE_BYTES) return c.json({ error: 'That picture is too big.' }, 413);
    try {
      await putFile(a.id, name, new Uint8Array(await c.req.arrayBuffer()));
      return c.json({ ok: true });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get('/v1/sync/files/:folder/:name', async (c) => {
    const a = await syncAccount(c);
    if (a instanceof Response) return a;
    const name = `${c.req.param('folder')}/${c.req.param('name')}`;
    if (!validFileName(name)) return c.json({ error: 'Bad file name.' }, 400);
    const bytes = await getFile(a.id, name);
    if (!bytes) return c.json({ error: 'Not found' }, 404);
    const type = name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    return c.body(new Uint8Array(bytes), 200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable' });
  });
}
