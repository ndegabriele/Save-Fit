/** Tapping Home in the tab bar (even when already there) brings Home back to the workouts list. */
const listeners = new Set<() => void>();

export const homeTab = {
  tapped() {
    listeners.forEach((f) => f());
  },
  onTap(f: () => void) {
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  },
};
