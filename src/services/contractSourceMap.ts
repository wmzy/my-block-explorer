import { get, longRunningApi } from '@/util/http';
import { isRecord } from '@/util/isRecord';
import { parseContractSourceMap } from '@/util/sourceMap';
import { createTtlLruCache } from '@/util/ttlLruCache';
import { withTimeout } from '@/util/withTimeout';

/** Explicit budget for one frame's source-map lookup (the backend may consult Sourcify). */
export const FRAME_SOURCE_MAP_BUDGET_MS = 20_000;

const FRAME_SOURCE_MAP_CACHE_TTL_MS = 5 * 60_000;
const FRAME_SOURCE_MAP_CACHE_MAX_ENTRIES = 32;

export type FrameSourceMapKind = 'runtime' | 'creation';

export type FrameSourceMapData = {
  sourceMap: string;
  sourceIds: Record<string, number>;
  sources: Record<string, string>;
};

const frameSourceMapRequests = createTtlLruCache<Promise<FrameSourceMapData | null>>({
  ttlMs: FRAME_SOURCE_MAP_CACHE_TTL_MS,
  maxEntries: FRAME_SOURCE_MAP_CACHE_MAX_ENTRIES,
});

const collectSources = (
  contractSource: Record<string, unknown>,
  sourceIds: Record<string, number>,
): Record<string, string> => {
  const sources: Record<string, string> = {};
  if (Array.isArray(contractSource.sourceFiles)) {
    for (const file of contractSource.sourceFiles) {
      if (isRecord(file) && typeof file.filename === 'string' && typeof file.content === 'string') {
        sources[file.filename] = file.content;
      }
    }
  }
  if (Object.keys(sources).length > 0) return sources;
  // Single-file source bundles carry only the bare sourceCode; its name comes from sourceIds.
  const sourceCode = typeof contractSource.sourceCode === 'string' ? contractSource.sourceCode : '';
  const filenames = Object.keys(sourceIds);
  if (sourceCode !== '' && filenames.length === 1) {
    sources[filenames[0]] = sourceCode;
  }
  return sources;
};

const requestFrameSourceMap = async (
  chainId: number,
  address: string,
  kind: FrameSourceMapKind,
): Promise<FrameSourceMapData | null> => {
  const response = await get<unknown>(
    `/api/chains/${chainId}/contracts/${address}/source`,
    undefined,
    longRunningApi,
  );
  if (!isRecord(response) || !isRecord(response.contractSource)) return null;
  const contractSource = response.contractSource;
  const stored = parseContractSourceMap(contractSource.sourceMap);
  if (stored === undefined) return null;
  const sourceMap = kind === 'runtime' ? stored.runtime : stored.creation;
  if (sourceMap === undefined) return null;
  const sources = collectSources(contractSource, stored.sourceIds);
  if (Object.keys(sources).length === 0) return null;
  return { sourceMap, sourceIds: stored.sourceIds, sources };
};

/**
 * Read a verified contract's stored source map (runtime or creation) plus its source
 * text, for mapping opcode pcs to source lines. Null means no source map is stored
 * (unverified, manually marked, or Blockscan-only source). Settled results and nulls
 * are cached briefly; failures are dropped so Retry reaches the API again.
 */
export function fetchFrameSourceMap(
  chainId: number,
  address: string,
  kind: FrameSourceMapKind,
): Promise<FrameSourceMapData | null> {
  const key = `${chainId}:${address.toLowerCase()}:${kind}`;
  const cached = frameSourceMapRequests.get(key);
  if (cached !== undefined) return cached;
  const request = withTimeout(
    requestFrameSourceMap(chainId, address, kind),
    FRAME_SOURCE_MAP_BUDGET_MS,
    'Frame source map',
  );
  frameSourceMapRequests.set(key, request);
  request.catch(() => {
    if (frameSourceMapRequests.get(key) === request) frameSourceMapRequests.delete(key);
  });
  return request;
}
