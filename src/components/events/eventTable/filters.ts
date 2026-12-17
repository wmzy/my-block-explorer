import type { EventFilterState } from '../EventFilterPanel';

// Serialize the active (non-empty) ABI arg filters as the `argFilters` query
// param consumed by the events API; undefined when nothing is set.
export const argFiltersQueryParam = (abiFilters?: Record<string, string>): string | undefined => {
  if (!abiFilters) return undefined;
  const active = Object.fromEntries(Object.entries(abiFilters).filter(([, value]) => value !== ''));
  return Object.keys(active).length > 0 ? JSON.stringify(active) : undefined;
};

// Empty-state honesty: with filters applied, an empty page means nothing
// matched them; without any, it means nothing is indexed (yet). Different
// problems, different guidance.
export const hasActiveEventFilters = (filters: EventFilterState): boolean =>
  filters.eventName !== undefined ||
  filters.fromBlock !== undefined ||
  filters.toBlock !== undefined ||
  argFiltersQueryParam(filters.abiFilters) !== undefined;
