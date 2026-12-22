export type GuardedStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const readStorageItem = (
  key: string,
  fallback: null = null,
  storage?: GuardedStorage,
): string | null => {
  try {
    return (storage ?? globalThis.localStorage).getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};

export const readSessionItem = (
  key: string,
  fallback: null = null,
  storage?: GuardedStorage,
): string | null => {
  try {
    return (storage ?? globalThis.sessionStorage).getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};

export const writeStorageItem = (
  key: string,
  value: string,
  storage?: GuardedStorage,
): boolean => {
  try {
    (storage ?? globalThis.localStorage).setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

export const removeStorageItem = (key: string, storage?: GuardedStorage): boolean => {
  try {
    (storage ?? globalThis.localStorage).removeItem(key);
    return true;
  } catch {
    return false;
  }
};

export const removeSessionItem = (key: string, storage?: GuardedStorage): boolean => {
  try {
    (storage ?? globalThis.sessionStorage).removeItem(key);
    return true;
  } catch {
    return false;
  }
};
