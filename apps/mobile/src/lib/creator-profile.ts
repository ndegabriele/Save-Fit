/**
 * Where a coach's profile lives, so their name on a workout opens it (Nick, 2026-12-09): in the
 * platform's own app when the phone has it, otherwise the profile on the web.
 *
 * No imports on purpose: the tests read this file straight from Node.
 */

export type ProfilePlatform = 'instagram' | 'tiktok' | 'youtube' | 'facebook';

export interface ProfileLinks {
  /** Opens the profile in the platform's app; null where its web address already does that (a universal link). */
  app: string | null;
  /** The profile on the web: the fallback, and what a phone without the app opens. */
  web: string;
}

/** A handle as the platform spells it in a profile address, or null for anything that isn't one (a display name, a blank). */
export function cleanHandle(handle: string | null | undefined): string | null {
  const h = handle?.trim().replace(/^@+/, '') ?? '';
  return /^[A-Za-z0-9._-]{1,64}$/.test(h) ? h : null;
}

/**
 * The coach's profile addresses, or null when we can't tell where it is: no handle, or a site we
 * don't know. A Facebook coach's handle is their profile's address name (facebook.com/kbmhvadimf),
 * read from the post's page.
 *
 * Instagram gets its own app address: its web links don't always hand over to the app. TikTok,
 * YouTube and Facebook profile links on the web open their apps by themselves when installed.
 */
export function profileLinks(platform: string | null | undefined, handle: string | null | undefined): ProfileLinks | null {
  const h = cleanHandle(handle);
  if (!h) return null;
  if (platform === 'instagram') return { app: `instagram://user?username=${h}`, web: `https://www.instagram.com/${h}/` };
  if (platform === 'tiktok') return { app: null, web: `https://www.tiktok.com/@${h}` };
  if (platform === 'youtube') return { app: null, web: `https://www.youtube.com/@${h}` };
  if (platform === 'facebook') return { app: null, web: `https://www.facebook.com/${h}` };
  return null;
}
