import { MANUAL_BASE_STORAGE_KEY } from '@/util/storageKeys';
import { readStorageItem, writeStorageItem } from '@/util/storageAccess';

export function getSameOriginApiBase(): string | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  const marker = document.querySelector('meta[name="explorer-api"][content="same-origin"]');
  return marker === null ? null : window.location.origin;
}

let apiBase = getSameOriginApiBase() ?? '';

const listeners = new Set<() => void>();

export function getStoredManualBase(): string | null {
  return readStorageItem(MANUAL_BASE_STORAGE_KEY);
}

export function storeManualBase(url: string): void {
  writeStorageItem(MANUAL_BASE_STORAGE_KEY, url);
}

export function getApiBase(): string {
  return apiBase;
}

export function setApiBase(url: string): void {
  if (apiBase === url) return;
  apiBase = url;
  for (const fn of listeners) {
    fn();
  }
}

export function onApiBaseChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
