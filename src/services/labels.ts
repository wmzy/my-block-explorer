import { api, get, put, del, withSignal } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';

type AddressLabelResult = {
  chainId: number;
  address: string;
  label: string | null;
  note: string | null;
  source: 'builtin' | 'user';
};

type LabelResponse = { label?: unknown; note?: unknown; source?: unknown };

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
  const source = body.source === 'builtin' ? 'builtin' : 'user';
  return { chainId, address, label, note, source };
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

export function labelMatchesTarget(
  result: AddressLabelResult | undefined,
  chainId: number,
  address: string,
): boolean {
  return result?.chainId === chainId && result.address === address.toLowerCase();
}
