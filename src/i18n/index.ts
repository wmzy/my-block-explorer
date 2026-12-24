import { useSyncExternalStore } from 'react';

import { getLocale, subscribeLocale, type Locale } from './locale';

export * from './locale';

/**
 * Subscribes a component to locale changes. Components rendered directly in tests
 * (no provider) still get the module-level locale via `getLocale()`; `t()` works
 * without any hook. The app root calls `useLocale()` so a language switch re-renders
 * the whole tree (its fresh element tree re-renders every `t()`-using child).
 */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}
