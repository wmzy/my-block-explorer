export type TtlLruCache<T> = {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  delete(key: string): void;
  clear(): void;
  size(): number;
};

type Entry<T> = {
  expiresAt: number;
  value: T;
};

export function createTtlLruCache<T>(options: {
  ttlMs: number;
  maxEntries: number;
  now?: () => number;
}): TtlLruCache<T> {
  const { ttlMs, maxEntries } = options;
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, Entry<T>>();

  const get = (key: string): T | undefined => {
    const entry = entries.get(key);
    if (entry === undefined) return undefined;
    if (now() > entry.expiresAt) {
      entries.delete(key);
      return undefined;
    }
    entries.delete(key);
    entries.set(key, entry);
    return entry.value;
  };

  const set = (key: string, value: T): void => {
    entries.delete(key);
    entries.set(key, { expiresAt: now() + ttlMs, value });
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  };

  return {
    get,
    set,
    delete: key => entries.delete(key),
    clear: () => entries.clear(),
    size: () => entries.size,
  };
}
