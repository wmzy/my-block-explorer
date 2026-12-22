import type { CacheProvider } from 'react-toolroom/async';

import { refresh } from '@native-router/core';

export const DEFAULT_STALE_TIME = 2000;
const noop = () => undefined;

export type LoaderCtx = {
  search?: unknown;
  params?: unknown;
  router?: unknown;
  signal?: AbortSignal;
};

const bindings = new WeakMap<
  CacheProvider<unknown, unknown[]>,
  {
    router: unknown;
    scheduled: boolean;
    seen: Map<string, unknown>;
    warned?: boolean;
  }
>();

function snapshotValues(cache: CacheProvider<unknown, unknown[]>) {
  return new Map((cache.snapshot?.() ?? []).map(e => [e.key, e.value]));
}

export function resetRefreshSeen<T, K extends unknown[]>(cache: CacheProvider<T, K>) {
  const binding = bindings.get(cache as unknown as CacheProvider<unknown, unknown[]>);
  if (binding) binding.seen = new Map();
}

function bindRefresh(cache: CacheProvider<unknown, unknown[]>, router: unknown) {
  let binding = bindings.get(cache);
  if (binding) {
    if (import.meta.env.DEV && binding.router !== router && !binding.warned) {
      binding.warned = true;
      console.warn(
        '[loaderCache] One cache is used by multiple routers: the refresh target has switched to the router that used it last. ' +
        'If this sharing is unintentional, check the cache-to-router pairing. Warned once per cache.',
      );
    }
    binding.router = router;
    return;
  }
  binding = { router, scheduled: false, seen: snapshotValues(cache) };
  bindings.set(cache, binding);
  cache.subscribe?.(e => {
    const cur = bindings.get(cache);
    if (!cur) return;
    const next = snapshotValues(cache);
    let changed = false;
    if (e.type === 'set') {
      for (const [k, v] of next) {
        if (cur.seen.has(k) && cur.seen.get(k) !== v) {
          changed = true;
          break;
        }
      }
    }
    for (const [k, v] of next) cur.seen.set(k, v);
    if (!changed || !cur.router || cur.scheduled) return;
    cur.scheduled = true;
    queueMicrotask(() => {
      cur.scheduled = false;
      void Promise.resolve(refresh(cur.router as Parameters<typeof refresh>[0])).catch(noop);
    });
  });
}

export function withCache<
  T,
  K extends unknown[],
  C extends LoaderCtx = LoaderCtx,
  F extends (ctx: C) => Promise<unknown> = never,
>(
  cache: CacheProvider<T, K>,
  keyOf: (ctx: C) => unknown[],
  fn: F,
  opts?: { staleTime?: number; maxAge?: number },
): F {
  const staleTime = opts?.staleTime ?? DEFAULT_STALE_TIME;
  const maxAge = opts?.maxAge;
  const peek = cache.peek?.bind(cache);
  const load = cache.load?.bind(cache);
  if (!peek || !load) {
    throw new Error(
      '[withCache] cache is missing peek/load members — create it via createQueryCache (createMemoryCacheProvider)',
    );
  }
  const run = fn as (ctx: C) => Promise<T>;
  return (async (ctx: C): Promise<unknown> => {
    if (ctx.router !== undefined) {
      bindRefresh(cache as unknown as CacheProvider<unknown, unknown[]>, ctx.router);
    }
    const args = keyOf(ctx) as K;
    const entry = peek(args);
    if (entry) {
      const age = Date.now() - entry.cachedAt;
      if (age < staleTime) {
        return entry.value;
      }
      if (maxAge !== undefined && age > maxAge) {
        return load(args, () => run(ctx));
      }
      void load(args, () => run(ctx)).catch(noop);
      return entry.value;
    }
    return load(args, () => run(ctx));
  }) as F;
}
