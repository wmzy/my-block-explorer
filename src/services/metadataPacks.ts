import type {
  MetadataPackId,
  MetadataPackInstallResponse,
  MetadataPacksResponse,
} from '@/types/metadata';
import { api, del, get, packDownloadApi, post, withSignal } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import { clearAddressLabelCache } from '@/services/labels';
import { clearAddressInfoCache } from '@/services/addresses';

const parsePacksResponse = (
  body: MetadataPacksResponse | null | undefined,
): MetadataPacksResponse => {
  if (body === null || typeof body !== 'object' || !Array.isArray(body.packs)) {
    throw new ApiError('Malformed metadata packs response', 0);
  }
  return { packs: body.packs };
};

export async function fetchMetadataPacks(signal?: AbortSignal): Promise<MetadataPacksResponse> {
  const body = await get<MetadataPacksResponse>(
    '/api/metadata-packs',
    undefined,
    withSignal(api, signal),
  );
  return parsePacksResponse(body);
}

const metadataPacksCache = createQueryCache<MetadataPacksResponse, []>('metadata-packs');

const queryMetadataPacks = bindQueryFn(fetchMetadataPacks, metadataPacksCache);

// Packs change only through explicit installs/removes (which clear this cache), so a
// longer stale time avoids re-reading the list on every logo in a token table.
const useMetadataPacksQuery = createQueryHook({ queryFn: queryMetadataPacks, staleTime: 30_000 });

export function useMetadataPacks() {
  return useMetadataPacksQuery([]);
}

export function clearMetadataPacksCache(): void {
  metadataPacksCache.clear();
}

/** True when the given pack is in the response and marked installed. */
export function isPackInstalled(
  data: MetadataPacksResponse | undefined,
  packId: MetadataPackId,
): boolean {
  return data?.packs.some(pack => pack.id === packId && pack.installed) === true;
}

// Installed packs change labels (public-labels) and phishing flags (phishing-addresses),
// so the per-address caches must drop their stale rows as well.
function clearDependentCaches(): void {
  clearMetadataPacksCache();
  clearAddressLabelCache();
  clearAddressInfoCache();
}

export async function installMetadataPack(packId: string): Promise<MetadataPackInstallResponse> {
  const result = await post<MetadataPackInstallResponse>(
    `/api/metadata-packs/${encodeURIComponent(packId)}/install`,
    {},
    packDownloadApi,
  );
  clearDependentCaches();
  return result;
}

export async function removeMetadataPack(packId: string): Promise<void> {
  await del(`/api/metadata-packs/${encodeURIComponent(packId)}`);
  clearDependentCaches();
}
