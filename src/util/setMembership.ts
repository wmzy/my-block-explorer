// Immutable Set toggle used by expandable rows: add when absent, remove when present.
export const toggledInSet = <T>(prev: ReadonlySet<T>, key: T): Set<T> => {
  const next = new Set(prev);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
};
