import { useEffect } from 'react';
import { usePlayerStills } from '@/components/workout/player-stills';
import { setOfficialTake } from '@/lib/stream-import';

/**
 * Lets a streamed import (lib/stream-import) take stills from TikTok's or YouTube's own player when
 * there's no other way: the player shows full screen, plays the video once, muted, and closes. Mounted
 * once at the root, so it works whichever screen the person is on.
 */
export function StreamImportHost() {
  // The plain look: a normal Save workout shows no player names, clocks or counts.
  const stills = usePlayerStills({ look: 'app' });
  const { take } = stills;
  useEffect(() => {
    setOfficialTake(take);
    return () => setOfficialTake(null);
  }, [take]);
  return stills.element;
}
