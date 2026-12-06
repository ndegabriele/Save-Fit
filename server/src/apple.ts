import { createPublicKey, verify } from 'node:crypto';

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
