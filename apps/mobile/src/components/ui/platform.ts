import { ExternalLink, Facebook, Instagram, TikTok, YouTube, type AppIcon } from '@/components/ui/icons';
import { postPlatform, type PostPlatform } from '@/lib/stream';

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
