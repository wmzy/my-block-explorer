// Runtime API base URL shared by the HTTP layer, plus the localStorage
// slot for the explicitly chosen manual base.
//
// Precedence contract:
//
//   1. Same-origin mode: the document was served by the explorer API
//      itself (the CLI's default single-process shape, or the Vite dev
//      server's /api proxy). A marker meta tag injected by the server says so and the
//      base is this page's own origin — no port scan, no setup screen,
//      and API calls are genuine same-origin requests.
//   2. An explicitly stored manual base (entered in the setup panel) is
//      probed first on every startup and wins while it is alive.
//   3. The auto-scanned base (localhost:8201–8205) only fills the slot
//      when nothing above applies.
//   4. '' means "not connected": the app runs in degraded RPC-only mode
//      and backend-indexed surfaces must fail fast instead of firing a
//      request against an unintended same-origin target.

import { MANUAL_BASE_STORAGE_KEY } from '@/util/storageKeys';
import { readStorageItem, writeStorageItem } from '@/util/storageAccess';

/** The page's own origin when the API served this document, else null. */
export function getSameOriginApiBase(): string | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  const marker = document.querySelector('meta[name="explorer-api"][content="same-origin"]');
  return marker === null ? null : window.location.origin;
}

// Module load happens before the first render, so same-origin mode never
// flashes the discovery screen or the degraded banner.
let apiBase = getSameOriginApiBase() ?? '';

const listeners = new Set<() => void>();

/** The explicitly chosen backend base, if the user ever saved one. */
export function getStoredManualBase(): string | null {
  // Unavailable storage reads as "nothing stored" — the port scan then
  // fills the slot. Throwing here used to abort the whole discovery
  // bootstrap (see util/storageAccess).
  return readStorageItem(MANUAL_BASE_STORAGE_KEY);
}

/** Persist an explicit (manual) backend base. It takes precedence over scans. */
export function storeManualBase(url: string): void {
  // Best-effort: with storage blocked the choice simply lasts for this
  // session, which is strictly better than failing the connection the
  // health probe already accepted.
  writeStorageItem(MANUAL_BASE_STORAGE_KEY, url);
}

export function getApiBase(): string {
  return apiBase;
}

// Idempotent: re-setting the current value is a no-op and fires nothing.
export function setApiBase(url: string): void {
  if (apiBase === url) return;
  apiBase = url;
  for (const fn of listeners) {
    fn();
  }
}

// Returns the unsubscribe function.
export function onApiBaseChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
