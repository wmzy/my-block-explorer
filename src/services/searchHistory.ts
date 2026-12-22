import { SEARCH_HISTORY_STORAGE_KEY } from '@/util/storageKeys';
import { readStorageItem, writeStorageItem } from '@/util/storageAccess';

export { SEARCH_HISTORY_STORAGE_KEY };

export const SEARCH_HISTORY_MAX_ENTRIES = 10;

export type SearchHistoryEntry = { query: string; chainId?: number };

const hasUsableChainId = (value: { chainId?: unknown }): boolean =>
  value.chainId === undefined ||
  (typeof value.chainId === 'number' && Number.isInteger(value.chainId));

const isEntry = (value: unknown): value is SearchHistoryEntry =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { query?: unknown }).query === 'string' &&
  hasUsableChainId(value);

const persist = (entries: SearchHistoryEntry[]): SearchHistoryEntry[] => {
  writeStorageItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(entries));
  return entries;
};

export function readSearchHistory(): SearchHistoryEntry[] {
  const raw = readStorageItem(SEARCH_HISTORY_STORAGE_KEY);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isEntry).slice(0, SEARCH_HISTORY_MAX_ENTRIES);
  } catch {
    return [];
  }
}

export function recordSearchHistoryEntry(query: string, chainId: number): SearchHistoryEntry[] {
  const trimmed = query.trim();
  if (!trimmed) return readSearchHistory();

  const rest = readSearchHistory().filter(entry => entry.query !== trimmed);
  return persist([{ query: trimmed, chainId }, ...rest].slice(0, SEARCH_HISTORY_MAX_ENTRIES));
}

export function removeSearchHistoryEntry(query: string, chainId?: number): SearchHistoryEntry[] {
  return persist(
    readSearchHistory().filter(entry => !(entry.query === query && entry.chainId === chainId)),
  );
}

export function clearSearchHistory(): SearchHistoryEntry[] {
  return persist([]);
}
