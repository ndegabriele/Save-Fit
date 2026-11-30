/**
 * Reels Nick saved on Instagram, queued in the library's "Ready to import" list on first launch
 * so they can be converted with one tap once the server is running. Development builds only:
 * a Release / TestFlight install starts with an empty list (installs that already have the list keep it).
 */
export const STARTER_LINKS: string[] = __DEV__
  ? ['https://www.instagram.com/reel/DgKzU4DxOZZ/', 'https://www.instagram.com/reel/DfklPZAuls8/', 'https://www.instagram.com/reel/DcqfOMgzUpf/']
  : [];
