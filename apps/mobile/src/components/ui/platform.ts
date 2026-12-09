import { ExternalLink, Facebook, Instagram, TikTok, YouTube, type AppIcon } from '@/components/ui/icons';
import { Linking } from 'react-native';
import { profileLinks, type ProfileLinks } from '@/lib/creator-profile';
import { postPlatform, type PostPlatform } from '@/lib/stream';
import type { Creator } from '@/lib/types';

const ICON: Record<PostPlatform, AppIcon> = { instagram: Instagram, tiktok: TikTok, youtube: YouTube, facebook: Facebook };
const NAME: Record<PostPlatform, string> = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook' };

export interface PostLink {
  url: string;
  /** The app's mark (a plain "open" arrow for any other site). */
  icon: AppIcon;
  /** "Instagram", or null for any other site. */
  name: string | null;
}

/**
 * Where a workout's post lives, for its link beside the heart and the small logo beside the coach.
 * Null without a web address (your own video, a merged workout: each part keeps its own).
 */
export function postLink(url: string | null | undefined): PostLink | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const platform = postPlatform(url);
  return { url, icon: platform ? ICON[platform] : ExternalLink, name: platform ? NAME[platform] : null };
}

/**
 * A coach's profile, for their name on a workout: the platform from the coach (or, for older
 * workouts, the post's address) and their handle. Null when we can't tell where it is.
 */
export function creatorProfile(creator: Creator | null | undefined, postUrl: string | null | undefined): ProfileLinks | null {
  if (!creator) return null;
  const platform = creator.platform && creator.platform !== 'other' ? creator.platform : postPlatform(postUrl ?? null);
  return profileLinks(platform, creator.handle);
}

/** Opens a coach's profile in the platform's app, or on the web when the phone doesn't have the app. */
export async function openProfile(links: ProfileLinks): Promise<void> {
  if (links.app) {
    try {
      await Linking.openURL(links.app);
      return;
    } catch {
      // No app for that address: the web profile below.
    }
  }
  await Linking.openURL(links.web).catch(() => {});
}
