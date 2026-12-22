export type SortConfig = {
  key: string;
  direction: 'asc' | 'desc';
  type?: 'numeric' | 'text' | 'address' | 'timestamp';
  priority?: number;
};

export type SortMetrics = {
  rowCount: number;
  sortKeys: string[];
  durationMs: number;
};

const EXACT_DECIMAL = /^-?\d+$/;

function compareNumbersExactly(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  const aStr = a.toString();
  const bStr = b.toString();
  if (EXACT_DECIMAL.test(aStr) && EXACT_DECIMAL.test(bStr)) {
    const aBig = BigInt(aStr);
    const bBig = BigInt(bStr);
    return aBig > bBig ? 1 : aBig < bBig ? -1 : 0;
  }
  return parseFloat(aStr) - parseFloat(bStr);
}

function extractValue(obj: Record<string, unknown>, keyPath: string): unknown {
  return keyPath.split('.').reduce<unknown>((current, key) => {
    if (current !== null && typeof current === 'object') {
      return (current as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

function compareValues(a: unknown, b: unknown, config: SortConfig): number {
  if (a == null && b == null) return 0;
  if (a == null) return config.direction === 'asc' ? -1 : 1;
  if (b == null) return config.direction === 'asc' ? 1 : -1;

  let comparison: number;

  switch (config.type) {
    case 'numeric':
      comparison = compareNumbersExactly(a, b);
      break;
    case 'timestamp':
      comparison = new Date(String(a)).getTime() - new Date(String(b)).getTime();
      break;
    case 'address':
    case 'text':
    default:
      comparison = a.toString().toLowerCase().localeCompare(b.toString().toLowerCase());
      break;
  }

  return config.direction === 'desc' ? -comparison : comparison;
}

export function multiKeySort<T>(
  data: readonly T[],
  sortConfigs: readonly SortConfig[],
): { rows: T[]; metrics: SortMetrics } {
  const start = performance.now();
  const configs = [...sortConfigs].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));

  const rows = [...data].sort((a, b) => {
    for (const config of configs) {
      const result = compareValues(
        extractValue(a as Record<string, unknown>, config.key),
        extractValue(b as Record<string, unknown>, config.key),
        config,
      );
      if (result !== 0) return result;
    }
    return 0;
  });

  return {
    rows,
    metrics: {
      rowCount: rows.length,
      sortKeys: configs.map(config => config.key),
      durationMs: performance.now() - start,
    },
  };
}
