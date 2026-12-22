const MS_PER_HOUR = 1000 * 60 * 60;

export function ageHours(date: Date | null | undefined): number {
  if (date === null || date === undefined) return Number.POSITIVE_INFINITY;
  return (Date.now() - date.getTime()) / MS_PER_HOUR;
}

export function negativeEntryFresh(fetchedAt: Date | null | undefined, ttlHours: number): boolean {
  return ageHours(fetchedAt) < ttlHours;
}

export const NOT_FOUND_CACHE_TTL_HOURS = 24;
