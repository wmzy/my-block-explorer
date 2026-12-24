import { readStorageItem, writeStorageItem } from '@/util/storageAccess';
import { LOCALE_STORAGE_KEY } from '@/util/storageKeys';

import { enMessages, type MessageKey, type MessageParams } from './catalog/en';
import { zhCNMessages } from './catalog/zh-CN';

export { LOCALE_STORAGE_KEY };

export const SUPPORTED_LOCALES = ['en', 'zh-CN'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

// A lookup function instead of an object keyed by Locale: `{ en: …, 'zh-CN': … }` trips
// the stylistic quote-props rule while Prettier unquotes `en` (and both are enforced).
const catalogFor = (locale: Locale): Record<MessageKey, string> =>
  locale === 'zh-CN' ? zhCNMessages : enMessages;

let currentLocale: Locale = DEFAULT_LOCALE;
const listeners = new Set<() => void>();

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'zh-CN';
}

export function normalizeLocale(value: string | null | undefined): Locale | null {
  return isLocale(value) ? value : null;
}

/** The explicit stored choice (be:locale), or null when the user never picked one. */
export function readStoredLocale(): Locale | null {
  return normalizeLocale(readStorageItem(LOCALE_STORAGE_KEY));
}

/**
 * Explicit stored choice wins; otherwise the browser's first preferred language
 * decides — `zh`, `zh-*` / `zh_*` → zh-CN, anything else → en.
 */
export function resolveLocale(
  stored: string | null | undefined,
  languages: readonly string[],
): Locale {
  const explicit = normalizeLocale(stored);
  if (explicit !== null) return explicit;
  const first = languages[0]?.toLowerCase() ?? '';
  return first === 'zh' || first.startsWith('zh-') || first.startsWith('zh_')
    ? 'zh-CN'
    : DEFAULT_LOCALE;
}

function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages;
  }
  return typeof navigator.language === 'string' && navigator.language !== ''
    ? [navigator.language]
    : [];
}

export function resolveInitialLocale(): Locale {
  return resolveLocale(readStorageItem(LOCALE_STORAGE_KEY), browserLanguages());
}

export function getLocale(): Locale {
  return currentLocale;
}

function applyDocumentLang(locale: Locale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function applyLocale(locale: Locale, persist: boolean): void {
  const changed = locale !== currentLocale;
  currentLocale = locale;
  applyDocumentLang(locale);
  if (persist) writeStorageItem(LOCALE_STORAGE_KEY, locale);
  if (changed) notify();
}

/**
 * Startup: resolve the initial locale (stored choice or browser preference) and set
 * <html lang>. An auto-detected default is not persisted — only an explicit choice
 * (`setLocale`) is written to be:locale.
 */
export function initLocale(): Locale {
  const locale = resolveInitialLocale();
  currentLocale = locale;
  applyDocumentLang(locale);
  return locale;
}

/** Explicit user choice: persists to be:locale, sets <html lang>, notifies subscribers. */
export function setLocale(locale: Locale): void {
  applyLocale(locale, true);
}

/** Re-read be:locale (e.g. after a backup restore wrote it) and apply without storing. */
export function syncLocaleFromStorage(): Locale {
  const locale = resolveLocale(readStorageItem(LOCALE_STORAGE_KEY), browserLanguages());
  applyLocale(locale, false);
  return locale;
}

const isDevEnvironment = (): boolean =>
  typeof import.meta !== 'undefined' &&
  (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV === true;

const PLACEHOLDER_RE = /\{(\w+)\}/g;

/**
 * Replaces `{name}` placeholders with the supplied params. Unknown placeholders are
 * left verbatim so a missing param is visible rather than silently dropped.
 */
export function formatMessage(template: string, params?: Record<string, string | number>): string {
  return template.replace(PLACEHOLDER_RE, (match, name: string) => {
    if (params !== undefined && Object.prototype.hasOwnProperty.call(params, name)) {
      return String(params[name]);
    }
    if (isDevEnvironment()) {
      console.warn(`[i18n] missing placeholder {${name}} in "${template}"`);
    }
    return match;
  });
}

function rawMessage(key: string): string {
  const template: string | undefined = catalogFor(currentLocale)[key as MessageKey];
  if (template === undefined) {
    if (isDevEnvironment()) {
      console.warn(`[i18n] missing message "${key}" for ${currentLocale}`);
    }
    return key;
  }
  return template;
}

/** The raw localized template for `key` (placeholders intact), for rich-text rendering. */
export function getMessageTemplate<K extends MessageKey>(key: K): string {
  return rawMessage(key);
}

function lookup(key: string, params?: Record<string, string | number>): string {
  return formatMessage(rawMessage(key), params);
}

export function translate<K extends MessageKey>(key: K, params?: MessageParams<K>): string {
  return lookup(key, params);
}

/** Short alias used by views and components. */
export const t = translate;

export type PluralBaseKey = {
  [K in MessageKey]: K extends `${infer Base}.one` ? Base : never;
}[MessageKey];

/** Returns the plural message key for a count: `.one` for English singular, `.other` otherwise. */
export function pluralKey(base: string, count: number, locale: Locale): string {
  const category = new Intl.PluralRules(locale).select(count);
  return `${base}.${category === 'one' ? 'one' : 'other'}`;
}

/** Plural lookup: renders `base.one` (English count 1) or `base.other`, injecting `{count}`. */
export function tPlural(
  base: PluralBaseKey,
  count: number,
  params?: Record<string, string | number>,
): string {
  return lookup(pluralKey(base, count, currentLocale), { ...params, count });
}
