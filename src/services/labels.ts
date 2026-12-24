import type { LabelsImportResponse } from '@/types/metadata';
import { api, get, getText, longRunningApi, postText, put, del, withSignal } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';

export type AddressLabelSource = 'builtin' | 'user' | 'pack';

export type AddressLabelResult = {
  chainId: number;
  address: string;
  label: string | null;
  note: string | null;
  source: AddressLabelSource;
  updatedAt: string | null;
};

type LabelResponse = {
  label?: unknown;
  note?: unknown;
  source?: unknown;
  updatedAt?: unknown;
};

const parseLabelSource = (raw: unknown): AddressLabelSource =>
  raw === 'builtin' || raw === 'pack' ? raw : 'user';

const parseUpdatedAt = (raw: unknown): string | null => {
  if (typeof raw !== 'string' || raw === '') return null;
  return Number.isNaN(Date.parse(raw)) ? null : raw;
};

const parseLabelResponse = (
  body: LabelResponse,
  chainId: number,
  address: string,
): AddressLabelResult => {
  const rawLabel = body.label;
  if (rawLabel !== undefined && rawLabel !== null && typeof rawLabel !== 'string') {
    throw new ApiError('Malformed label response', 0);
  }
  const label = typeof rawLabel === 'string' && rawLabel !== '' ? rawLabel : null;
  const note = typeof body.note === 'string' ? body.note : null;
  if (label === null && note === null) {
    throw new ApiError('Malformed label response: empty annotation', 0);
  }
  return {
    chainId,
    address,
    label,
    note,
    source: parseLabelSource(body.source),
    updatedAt: parseUpdatedAt(body.updatedAt),
  };
};

async function fetchAddressLabel(
  chainId: number,
  address: string,
  signal?: AbortSignal,
): Promise<AddressLabelResult | undefined> {
  if (chainId <= 0 || address === '') return undefined;
  const lower = address.toLowerCase();
  try {
    const body = await get<LabelResponse>(
      `/api/chains/${chainId}/labels/${lower}`,
      undefined,
      withSignal(api, signal),
    );
    return parseLabelResponse(body, chainId, lower);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

const addressLabelCache = createQueryCache<AddressLabelResult | undefined, [number, string]>(
  'address-label',
);

const queryAddressLabel = bindQueryFn(fetchAddressLabel, addressLabelCache);

const useAddressLabelQuery = createQueryHook({ queryFn: queryAddressLabel });

export function useAddressLabel(chainId: number, address: string) {
  return useAddressLabelQuery([chainId, address.toLowerCase()]);
}

/** Drops every cached address label — call after a pack install/remove or a CSV import. */
export function clearAddressLabelCache(): void {
  addressLabelCache.clear();
}

export async function saveAddressLabel(
  chainId: number,
  address: string,
  label: string | null,
  note: string | null,
): Promise<AddressLabelResult> {
  const lower = address.toLowerCase();
  const body = await put<LabelResponse>(`/api/chains/${chainId}/labels/${lower}`, {
    label,
    note,
  });
  return parseLabelResponse(body, chainId, lower);
}

export async function deleteAddressLabel(chainId: number, address: string): Promise<void> {
  await del(`/api/chains/${chainId}/labels/${address.toLowerCase()}`);
}

/** Raw CSV text of every label on this backend (`GET /api/labels/export`). Admin-gated. */
export function fetchLabelsCsv(): Promise<string> {
  return getText('/api/labels/export', 'text/csv', longRunningApi);
}

/** Imports labels from CSV text (`POST /api/labels/import`, body is text/csv). Admin-gated. */
export async function importLabelsCsv(text: string): Promise<LabelsImportResponse> {
  const result = await postText<LabelsImportResponse>(
    '/api/labels/import',
    text,
    'text/csv',
    longRunningApi,
  );
  clearAddressLabelCache();
  return result;
}

export function labelsCsvFilename(now = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `labels-${year}-${month}-${day}.csv`;
}

/** Fetches the labels CSV through the API and triggers a browser download of it. */
export async function downloadLabelsCsv(): Promise<void> {
  const text = await fetchLabelsCsv();
  const blob = new Blob([text], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = labelsCsvFilename();
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function labelMatchesTarget(
  result: AddressLabelResult | undefined,
  chainId: number,
  address: string,
): boolean {
  return result?.chainId === chainId && result.address === address.toLowerCase();
}
