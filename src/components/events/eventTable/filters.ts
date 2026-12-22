import type { EventFilterState } from '../EventFilterPanel';

export const argFiltersQueryParam = (abiFilters?: Record<string, string>): string | undefined => {
  if (!abiFilters) return undefined;
  const active = Object.fromEntries(Object.entries(abiFilters).filter(([, value]) => value !== ''));
  return Object.keys(active).length > 0 ? JSON.stringify(active) : undefined;
};

export const hasActiveEventFilters = (filters: EventFilterState): boolean =>
  filters.eventName !== undefined ||
  filters.fromBlock !== undefined ||
  filters.toBlock !== undefined ||
  argFiltersQueryParam(filters.abiFilters) !== undefined;
