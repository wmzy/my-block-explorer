import { db } from '../database/init';
import { providerLimitsByKind } from '../database/schema';
import { createLogger } from '../server/logger';

const logger = createLogger('provider-ceilings');

export type ProviderLimitKind = 'getLogs' | 'balanceScan';

const memory = new Map<string, bigint>();

const successes = new Map<string, number>();

export const PROVIDER_CEILING_GROWTH_STREAK = 8;
export const PROVIDER_CEILING_GROWTH_FACTOR = 2n;

let loaded: Promise<void> | null = null;

export const resetProviderCeilingsForTests = (): void => {
  memory.clear();
  successes.clear();
  loaded = null;
};

const keyOf = (chainId: number, kind: ProviderLimitKind): string => `${chainId}:${kind}`;

const loadOnce = (): Promise<void> => {
  loaded ??= (async () => {
    try {
      const rows = await db.select().from(providerLimitsByKind);
      for (const row of rows) {
        const key = keyOf(row.chainId, row.kind as ProviderLimitKind);
        if (row.maxSpan != null && !memory.has(key)) {
          memory.set(key, row.maxSpan);
        }
      }
    } catch (err) {
      logger.warn({ err }, 'Failed to load provider_limits_by_kind; continuing in-memory-only');
    }
  })();
  return loaded;
};

const persist = async (chainId: number, kind: ProviderLimitKind, span: bigint): Promise<void> => {
  try {
    await db
      .insert(providerLimitsByKind)
      .values({ chainId, kind, maxSpan: span, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [providerLimitsByKind.chainId, providerLimitsByKind.kind],
        set: { maxSpan: span, updatedAt: new Date() },
      });
  } catch (err) {
    logger.warn({ err, chainId, kind, span }, 'Failed to persist provider span ceiling');
  }
};

export const getProviderSpanCeiling = async (
  chainId: number,
  kind: ProviderLimitKind,
): Promise<bigint | undefined> => {
  const cached = memory.get(keyOf(chainId, kind));
  if (cached !== undefined) return cached;
  await loadOnce();
  return memory.get(keyOf(chainId, kind));
};

export const recordProviderSpanCeiling = (
  chainId: number,
  kind: ProviderLimitKind,
  span: bigint,
): void => {
  const key = keyOf(chainId, kind);
  successes.delete(key);
  memory.set(key, span);
  void persist(chainId, kind, span);
};

export const recordProviderSpanSuccess = (
  chainId: number,
  kind: ProviderLimitKind,
  acceptedSpan: bigint,
): void => {
  const key = keyOf(chainId, kind);
  const current = memory.get(key);
  if (current === undefined || acceptedSpan < current) return;
  const streak = (successes.get(key) ?? 0) + 1;
  if (streak < PROVIDER_CEILING_GROWTH_STREAK) {
    successes.set(key, streak);
    return;
  }
  const next = current * PROVIDER_CEILING_GROWTH_FACTOR;
  successes.set(key, 0);
  memory.set(key, next);
  void persist(chainId, kind, next);
  logger.info(
    { chainId, kind, from: current, to: next, streak },
    'Provider span ceiling recovered after a clean success streak',
  );
};
