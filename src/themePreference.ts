import { readStorageItem, writeStorageItem } from '@/util/storageAccess';
import { THEME_STORAGE_KEY } from '@/util/storageKeys';

export { THEME_STORAGE_KEY };

export type ThemePreference = 'light' | 'dark' | 'system';

const CYCLE_ORDER: readonly ThemePreference[] = ['light', 'dark', 'system'];

export function nextThemePreference(mode: ThemePreference): ThemePreference {
  return CYCLE_ORDER[(CYCLE_ORDER.indexOf(mode) + 1) % CYCLE_ORDER.length];
}

export function applyThemePreference(mode: ThemePreference): 'light' | 'dark' | null {
  return mode === 'system' ? null : mode;
}

export function readThemePreference(): ThemePreference {
  const raw = readStorageItem(THEME_STORAGE_KEY);
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

export function storeThemePreference(mode: ThemePreference): void {
  writeStorageItem(THEME_STORAGE_KEY, mode);
}

export function setDocumentThemeAttribute(mode: ThemePreference): void {
  const value = applyThemePreference(mode);
  if (value === null) {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.dataset.theme = value;
  }
}
