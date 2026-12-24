export type IndexedTxSource = {
  baseUrl: string;
  host: string;
};

const cache = new Map<string, Map<number, IndexedTxSource>>();

function parse(raw: string | undefined): Map<number, IndexedTxSource> {
  const key = raw ?? '';
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const sources = new Map<number, IndexedTxSource>();
  if (key.trim() !== '') {
    try {
      const value: unknown = JSON.parse(key);
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        for (const [chainIdRaw, urlRaw] of Object.entries(value as Record<string, unknown>)) {
          const chainId = Number(chainIdRaw);
          if (!Number.isSafeInteger(chainId) || chainId <= 0) continue;
          if (typeof urlRaw !== 'string') continue;
          let url: URL;
          try {
            url = new URL(urlRaw);
          } catch {
            continue;
          }
          if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
          sources.set(chainId, { baseUrl: url.toString(), host: url.host });
        }
      }
    } catch {
      // Malformed env: no source at all (never a half-configured one).
    }
  }
  cache.set(key, sources);
  return sources;
}

export function indexedTxSourceFor(
  chainId: number,
  raw: string | undefined = process.env.INDEXER_TX_APIS,
): IndexedTxSource | null {
  return parse(raw).get(chainId) ?? null;
}

export function allIndexedTxSources(
  raw: string | undefined = process.env.INDEXER_TX_APIS,
): Map<number, IndexedTxSource> {
  return parse(raw);
}

export function resetIndexedSourceCache(): void {
  cache.clear();
}
