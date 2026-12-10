import { createPublicKey, sign, verify } from 'node:crypto';

/**
 * Checks a Sign in with Apple identity token (a JWT signed by Apple) without any library:
 * signature against Apple's published keys, issuer, audience (our bundle id) and expiry.
 */

const ISSUER = 'https://appleid.apple.com';
const KEYS_URL = 'https://appleid.apple.com/auth/keys';

/** Bundle ids allowed as the token's audience (comma-separated). Must match the app's bundle id. */
export const APPLE_AUDIENCES = (process.env.APPLE_BUNDLE_ID || 'app.savefit.mobile').split(',').map((s) => s.trim()).filter(Boolean);

type Jwk = { kty: string; kid?: string; n?: string; e?: string; [k: string]: unknown };
let cache: { at: number; keys: Jwk[] } | null = null;

async function appleKeys(force = false): Promise<Jwk[]> {
  if (!force && cache && Date.now() - cache.at < 6 * 3600_000) return cache.keys;
  const res = await fetch(KEYS_URL, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Apple keys: ${res.status}`);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  cache = { at: Date.now(), keys };
  return keys;
}

export interface AppleIdentity {
  sub: string;
  email: string | null;
}

const b64 = (s: string) => Buffer.from(s, 'base64url');

export async function verifyAppleToken(token: string, opts: { keys?: Jwk[]; now?: number; audiences?: string[] } = {}): Promise<AppleIdentity> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Not a JWT');
  const [h, p, s] = parts as [string, string, string];
  const header = JSON.parse(b64(h).toString('utf8')) as { alg?: string; kid?: string };
  if (header.alg !== 'RS256') throw new Error('Unexpected algorithm');
  let keys = opts.keys ?? (await appleKeys());
  let jwk = keys.find((k) => k.kid === header.kid);
  // Apple rotates keys: refetch once for an unknown kid.
  if (!jwk && !opts.keys) {
    keys = await appleKeys(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error('Unknown signing key');
  const ok = verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk as never, format: 'jwk' }), b64(s));
  if (!ok) throw new Error('Bad signature');
  const claims = JSON.parse(b64(p).toString('utf8')) as { iss?: string; aud?: string; exp?: number; sub?: string; email?: string };
  const now = (opts.now ?? Date.now()) / 1000;
  if (claims.iss !== ISSUER) throw new Error('Wrong issuer');
  if (!claims.aud || !(opts.audiences ?? APPLE_AUDIENCES).includes(claims.aud)) throw new Error('Wrong audience');
  if (!claims.exp || claims.exp < now) throw new Error('Token expired');
  if (!claims.sub) throw new Error('No subject');
  return { sub: claims.sub, email: claims.email ?? null };
}

// ---- Token exchange and revocation (Sign in with Apple REST API) ----
//
// Apple requires an app with Sign in with Apple to revoke the person's tokens when they delete their
// account (TN3194). Revoking needs a refresh token, which only comes from exchanging the one-time
// authorization code the phone gets at sign-in. Both calls need a client secret: a short-lived JWT
// signed with a Sign in with Apple key from the Apple developer account (Keys → +, enable Sign in
// with Apple). Without these settings sign-in still works; only revocation is skipped (logged).
//   APPLE_TEAM_ID=ABCDE12345   APPLE_KEY_ID=XYZ987ABCD   APPLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n..."

const TEAM_ID = process.env.APPLE_TEAM_ID || '';
const KEY_ID = process.env.APPLE_KEY_ID || '';
const PRIVATE_KEY = (process.env.APPLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

export const appleRevokeConfigured = () => Boolean(TEAM_ID && KEY_ID && PRIVATE_KEY);

/** The client secret Apple's token endpoints want: an ES256 JWT, valid for 5 minutes. */
export function appleClientSecret(clientId: string, now = Date.now(), key = PRIVATE_KEY, keyId = KEY_ID, teamId = TEAM_ID): string {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(now / 1000);
  const head = `${enc({ alg: 'ES256', kid: keyId })}.${enc({ iss: teamId, iat, exp: iat + 300, aud: ISSUER, sub: clientId })}`;
  // ieee-p1363 gives the raw r||s signature JWTs use (not DER).
  const sig = sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' });
  return `${head}.${sig.toString('base64url')}`;
}

async function applePost(endpoint: 'token' | 'revoke', params: Record<string, string>): Promise<Response> {
  const clientId = APPLE_AUDIENCES[0] as string;
  const body = new URLSearchParams({ client_id: clientId, client_secret: appleClientSecret(clientId), ...params });
  return fetch(`${ISSUER}/auth/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(10_000),
  });
}

/** Swaps the one-time authorization code from sign-in for a refresh token. Null when not set up or Apple refuses. */
export async function exchangeAppleCode(code: string): Promise<string | null> {
  if (!appleRevokeConfigured()) return null;
  try {
    const res = await applePost('token', { grant_type: 'authorization_code', code });
    if (!res.ok) {
      console.warn(`[apple] code exchange refused: ${res.status} ${await res.text().catch(() => '')}`);
      return null;
    }
    return ((await res.json()) as { refresh_token?: string }).refresh_token ?? null;
  } catch (e) {
    console.warn(`[apple] code exchange failed: ${(e as Error).message}`);
    return null;
  }
}

/** Revokes a refresh token, so the app leaves "Apps using Apple ID" on the person's iPhone. Never throws. */
export async function revokeAppleToken(refreshToken: string): Promise<boolean> {
  if (!appleRevokeConfigured()) return false;
  try {
    const res = await applePost('revoke', { token: refreshToken, token_type_hint: 'refresh_token' });
    if (!res.ok) console.warn(`[apple] revoke refused: ${res.status}`);
    return res.ok;
  } catch (e) {
    console.warn(`[apple] revoke failed: ${(e as Error).message}`);
    return false;
  }
}
