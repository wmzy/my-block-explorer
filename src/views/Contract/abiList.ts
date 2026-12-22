export type AbiListEntry = {
  type?: string;
  name?: string;
  inputs?: Array<{ type?: string }>;
  outputs?: Array<{ type?: string }>;
  stateMutability?: string;
};

export const isAbiListEntry = (value: unknown): value is AbiListEntry =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export type AbiCategory = 'read' | 'write' | 'event' | 'error' | 'other';

export const ABI_CATEGORY_ORDER: readonly AbiCategory[] = [
  'read',
  'write',
  'event',
  'error',
  'other',
];

export const categoryOf = (entry: AbiListEntry): AbiCategory => {
  switch (entry.type) {
    case 'function':
      return entry.stateMutability === 'view' || entry.stateMutability === 'pure'
        ? 'read'
        : 'write';
    case 'event':
      return 'event';
    case 'error':
      return 'error';
    default:
      return 'other';
  }
};

export const abiEntryKey = (entry: AbiListEntry): string => {
  const types = (entry.inputs ?? []).map(input => input.type ?? '').join(',');
  return `${entry.type ?? ''}:${entry.name ?? ''}(${types})`;
};

export const formatAbiSignature = (entry: AbiListEntry): string => {
  const name = entry.name ?? '';
  const inputs = (entry.inputs ?? []).map(input => input.type ?? '').join(', ');
  const base = `${name}(${inputs})`;
  switch (entry.type) {
    case 'function': {
      const outputs = (entry.outputs ?? []).map(output => output.type ?? '').join(', ');
      return outputs === '' ? base : `${base} returns (${outputs})`;
    }
    case 'event':
      return `event ${base}`;
    case 'error':
      return `error ${base}`;
    case 'constructor':
      return `constructor(${inputs})`;
    case 'receive':
      return 'receive()';
    case 'fallback':
      return inputs === '' ? 'fallback()' : `fallback(${inputs})`;
    default:
      return base;
  }
};

export const categorize = (
  entries: readonly AbiListEntry[],
): Record<AbiCategory, AbiListEntry[]> => {
  const buckets: Record<AbiCategory, AbiListEntry[]> = {
    read: [],
    write: [],
    event: [],
    error: [],
    other: [],
  };
  for (const entry of entries) {
    buckets[categoryOf(entry)].push(entry);
  }
  return buckets;
};

export const categoryCounts = (entries: readonly AbiListEntry[]): Record<AbiCategory, number> => {
  const buckets = categorize(entries);
  return {
    read: buckets.read.length,
    write: buckets.write.length,
    event: buckets.event.length,
    error: buckets.error.length,
    other: buckets.other.length,
  };
};

export const buildAbiCopy = (
  selectedKeys: ReadonlySet<string>,
  entries: readonly AbiListEntry[],
): string => {
  const seen = new Set<string>();
  const merged: AbiListEntry[] = [];
  for (const entry of entries) {
    const key = abiEntryKey(entry);
    if (seen.has(key)) continue;
    if (selectedKeys.has(key) || categoryOf(entry) === 'error') {
      seen.add(key);
      merged.push(entry);
    }
  }
  return JSON.stringify(merged, null, 2);
};

export const parseAbiEntries = (raw: string): readonly AbiListEntry[] => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isAbiListEntry);
  } catch {
    return [];
  }
};
