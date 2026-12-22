import { api, get, withSignal } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import { chunk } from '@/util/chunk';

export type SignatureKind = 'function' | 'event';

export type ResolvedSignatures = {
  kind: SignatureKind;
  signatures: string[];
  source: 'openchain';
};

export type SignatureOutcome =
  | ResolvedSignatures
  | { kind: SignatureKind; signatures: []; notFound: true }
  | { unavailable: true };

type SignaturesResponse = {
  results?: Record<string, SignatureOutcome>;
};

const FUNCTION_SELECTOR_RE = /^0x[0-9a-f]{8}$/;
const EVENT_TOPIC0_RE = /^0x[0-9a-f]{64}$/;

const isRequestable = (selector: string): boolean =>
  FUNCTION_SELECTOR_RE.test(selector) || EVENT_TOPIC0_RE.test(selector);

const selectorOutcomeCache = new Map<string, SignatureOutcome>();

export function resetSignatureOutcomeCacheForTests(): void {
  selectorOutcomeCache.clear();
}

export const signaturesCache = createQueryCache<Record<string, SignatureOutcome>, [string]>(
  'signature-lookup',
);

const partitionSelectors = (
  joined: string,
): {
  outcomes: Record<string, SignatureOutcome>;
  misses: string[];
} => {
  const outcomes: Record<string, SignatureOutcome> = {};
  const misses: string[] = [];
  for (const selector of joined.split(',')) {
    if (selector === '') continue;
    const cached = selectorOutcomeCache.get(selector);
    if (cached !== undefined) {
      outcomes[selector] = cached;
    } else if (isRequestable(selector)) {
      misses.push(selector);
    }
  }
  return { outcomes, misses };
};

export async function fetchSignaturesStrict(
  joined: string,
  signal?: AbortSignal,
): Promise<Record<string, SignatureOutcome>> {
  const { outcomes, misses } = partitionSelectors(joined);
  if (misses.length === 0) return outcomes;

  const params: Record<string, string> = {};
  const functions = misses.filter(selector => FUNCTION_SELECTOR_RE.test(selector));
  const events = misses.filter(selector => EVENT_TOPIC0_RE.test(selector));
  if (functions.length > 0) params.function = functions.join(',');
  if (events.length > 0) params.event = events.join(',');

  const response = await get<SignaturesResponse>(
    '/api/signatures',
    params,
    withSignal(api, signal),
  );
  for (const selector of [...functions, ...events]) {
    const outcome = response.results?.[selector];
    if (outcome !== undefined && !('unavailable' in outcome)) {
      selectorOutcomeCache.set(selector, outcome);
      outcomes[selector] = outcome;
    } else {
      outcomes[selector] = { unavailable: true };
    }
  }
  return outcomes;
}

export async function fetchSignatures(
  joined: string,
  signal?: AbortSignal,
): Promise<Record<string, SignatureOutcome>> {
  try {
    return await fetchSignaturesStrict(joined, signal);
  } catch {
    const { outcomes, misses } = partitionSelectors(joined);
    for (const selector of misses) {
      outcomes[selector] = { unavailable: true };
    }
    return outcomes;
  }
}

const querySignatures = bindQueryFn(fetchSignatures, signaturesCache);

const useSignaturesQuery = createQueryHook({ queryFn: querySignatures });

const EMPTY_OUTCOMES: Record<string, SignatureOutcome> = {};

export function useSignatures(selectors: readonly string[]): Record<string, SignatureOutcome> {
  const digest = [...new Set(selectors.filter(selector => selector !== ''))].sort().join(',');
  const query = useSignaturesQuery([digest]);
  return query.data ?? EMPTY_OUTCOMES;
}

export const MAX_SELECTORS_PER_REQUEST = 25;

const MAX_BATCH_CHUNKS = 4;

export function useSignaturesBatched(
  selectors: readonly string[],
): Record<string, SignatureOutcome> {
  const chunks = chunk(
    [...new Set(selectors.filter(selector => selector !== ''))],
    MAX_SELECTORS_PER_REQUEST,
  ).slice(0, MAX_BATCH_CHUNKS);
  const chunk0 = useSignatures(chunks[0] ?? []);
  const chunk1 = useSignatures(chunks[1] ?? []);
  const chunk2 = useSignatures(chunks[2] ?? []);
  const chunk3 = useSignatures(chunks[3] ?? []);
  return { ...chunk0, ...chunk1, ...chunk2, ...chunk3 };
}

const querySignaturesStrict = bindQueryFn(fetchSignaturesStrict, signaturesCache);

const useSignaturesStrictQuery = createQueryHook({ queryFn: querySignaturesStrict });

export type SignatureLookup =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'found'; outcome: ResolvedSignatures }
  | { status: 'miss' }
  | { status: 'unavailable' }
  | { status: 'error'; error: unknown };

const idleLookup = { status: 'idle' } as const;

export function useSignatureLookup(
  selector: string | undefined,
): SignatureLookup & { refetch: () => void | Promise<unknown> } {
  const query = useSignaturesStrictQuery([selector ?? '']);
  if (selector === undefined) return { ...idleLookup, refetch: query.refetch };
  if (query.error !== undefined) {
    return { status: 'error', error: query.error, refetch: query.refetch };
  }
  const outcome = query.data?.[selector];
  if (outcome === undefined) return { status: 'loading', refetch: query.refetch };
  if ('unavailable' in outcome) return { status: 'unavailable', refetch: query.refetch };
  if ('notFound' in outcome) return { status: 'miss', refetch: query.refetch };
  return { status: 'found', outcome, refetch: query.refetch };
}
