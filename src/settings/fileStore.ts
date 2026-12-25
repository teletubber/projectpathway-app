// A small saved store: one JSON file in the app's data folder (see
// electron/main.cjs), or localStorage when run in a plain browser during
// development. Screens read it with a hook and update it with `update`.
import { useSyncExternalStore } from 'react';

export function fileStore<T>(name: 'settings' | 'custom-courses' | 'game-reviews' | 'puzzles' | 'repertoire' | 'play', fallback: T, check: (value: unknown) => T | null) {
  const lsKey = `pathway.${name}`;

  function load(): T {
    if (typeof window === 'undefined') return fallback;
    try {
      const text = window.pathway?.store ? window.pathway.store.load(name) : localStorage.getItem(lsKey);
      if (!text) return fallback;
      return check(JSON.parse(text)) ?? fallback;
    } catch (err) {
      console.error(`Could not read ${name}:`, err);
      return fallback;
    }
  }

  let state = load();
  const listeners = new Set<() => void>();

  return {
    get: () => state,
    /** Replaces the value, saves it, and updates every screen that shows it. */
    set(next: T) {
      state = next;
      const text = JSON.stringify(state, null, 1);
      if (window.pathway?.store) window.pathway.store.save(name, text);
      else localStorage.setItem(lsKey, text);
      listeners.forEach((l) => l());
    },
    use(): T {
      return useSyncExternalStore(
        (l) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
        () => state,
      );
    },
  };
}
