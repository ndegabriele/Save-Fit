import { create } from 'zustand';
import type { LocalVideo } from './api';

/**
 * The video the user just recorded or picked, waiting on the Save a workout screen. Not saved:
 * it only hands the file from the recorder back to that screen.
 */
export const usePickedVideo = create<{ video: LocalVideo | null; setVideo: (v: LocalVideo | null) => void }>((set) => ({
  video: null,
  setVideo: (video) => set({ video }),
}));
