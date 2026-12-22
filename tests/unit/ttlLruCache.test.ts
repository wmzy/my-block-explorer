import { describe, it, expect } from 'vitest';
import { createTtlLruCache } from '@/util/ttlLruCache';

describe('createTtlLruCache', () => {
  it('expires entries on read (lazy stale deletion, write-time expiry)', () => {
    let t = 0;
    const cache = createTtlLruCache<number>({ ttlMs: 1_000, maxEntries: 10, now: () => t });

    cache.set('a', 1);
    expect(cache.get('a')).toBe(1);

    t = 999;
    expect(cache.get('a')).toBe(1);
    t = 1_000;
    expect(cache.get('a')).toBe(1);
    t = 1_001;
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it('refreshes recency on read and evicts the oldest entry beyond maxEntries', () => {
    const t = 0;
    const cache = createTtlLruCache<string>({ ttlMs: 10_000, maxEntries: 2, now: () => t });

    cache.set('a', 'A');
    cache.set('b', 'B');
    expect(cache.get('a')).toBe('A');
    cache.set('c', 'C');

    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('A');
    expect(cache.get('c')).toBe('C');
    expect(cache.size()).toBe(2);
  });

  it('treats an overwrite as a re-write: newest recency, one entry', () => {
    let t = 0;
    const cache = createTtlLruCache<string>({ ttlMs: 10_000, maxEntries: 2, now: () => t });

    cache.set('a', 'A');
    cache.set('b', 'B');
    cache.set('a', 'A2');
    cache.set('c', 'C');

    expect(cache.size()).toBe(2);
    expect(cache.get('a')).toBe('A2');
    expect(cache.get('b')).toBeUndefined();

    t = 5_000;
    cache.set('a', 'A3');
    t = 12_000;
    expect(cache.get('a')).toBe('A3');
  });

  it('supports delete, clear and size', () => {
    const t = 0;
    const cache = createTtlLruCache<number>({ ttlMs: 1_000, maxEntries: 5, now: () => t });

    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.size()).toBe(2);

    cache.delete('a');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size()).toBe(1);
    cache.delete('nope');
    expect(cache.size()).toBe(1);

    cache.clear();
    expect(cache.size()).toBe(0);
    expect(cache.get('b')).toBeUndefined();
  });

  it('defaults the clock to Date.now', () => {
    const cache = createTtlLruCache<number>({ ttlMs: 60_000, maxEntries: 1 });
    cache.set('a', 1);
    expect(cache.get('a')).toBe(1);
  });
});
