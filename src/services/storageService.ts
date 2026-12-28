// Clean localStorage adapter so state persists across reloads during frontend demonstration.
// Can be replaced with Firebase Firestore / Auth persistence later without changing UI code.

const STORAGE_PREFIX = 'probashibondhu_demo_';

export const storageService = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },

  set<T>(key: string, value: T): void {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors in restricted preview browsers
    }
  },

  remove(key: string): void {
    try {
      window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    } catch {
      // Ignore
    }
  },
};
