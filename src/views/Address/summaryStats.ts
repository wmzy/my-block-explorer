import { t } from '@/i18n';
import { formatNativeDisplay, formatNumber } from '@/util/format';

export type SummaryTxRow = {
  readonly blockNumber: string | number;
  readonly fromAddress: string;
  readonly toAddress: string | null;
  readonly value: string | bigint;
  readonly timestamp?: string;
};

type SeenBoundary = {
  readonly blockNumber: number;
  readonly timestamp?: number;
};

type AddressSummaryStats = {
  readonly firstSeen: SeenBoundary | null;
  readonly lastSeen: SeenBoundary | null;
  readonly totalIn: bigint;
  readonly totalOut: bigint;
  readonly txCount: number;
};

const parseEpochMs = (iso: string | undefined): number | undefined => {
  if (iso === undefined || iso === '') return undefined;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? undefined : ms;
};

export function computeAddressSummaryStats(
  rows: readonly SummaryTxRow[],
  address: string,
): AddressSummaryStats {
  const lower = address.toLowerCase();
  let firstSeen: SeenBoundary | null = null;
  let lastSeen: SeenBoundary | null = null;
  let totalIn = 0n;
  let totalOut = 0n;
  for (const row of rows) {
    const blockNumber = Number(row.blockNumber);
    const timestamp = parseEpochMs(row.timestamp);
    if (firstSeen === null || blockNumber < firstSeen.blockNumber) {
      firstSeen = timestamp === undefined ? { blockNumber } : { blockNumber, timestamp };
    }
    if (lastSeen === null || blockNumber > lastSeen.blockNumber) {
      lastSeen = timestamp === undefined ? { blockNumber } : { blockNumber, timestamp };
    }
    const value = typeof row.value === 'bigint' ? row.value : BigInt(row.value);
    const to = row.toAddress;
    if (to !== null && to !== '' && to.toLowerCase() === lower) totalIn += value;
    if (row.fromAddress.toLowerCase() === lower) totalOut += value;
  }
  return { firstSeen, lastSeen, totalIn, totalOut, txCount: rows.length };
}

export function formatNativeTotal(value: bigint, decimals: number, symbol: string): string {
  return formatNativeDisplay(value, decimals, { symbol, fraction: 'fixed4', grouped: true });
}

export function formatSeenBoundary(
  seen: SeenBoundary,
  formatDateTime: (epochMs: number) => string,
): string {
  return seen.timestamp !== undefined
    ? formatDateTime(seen.timestamp)
    : t('address.summaryStats.block', { block: formatNumber(seen.blockNumber) });
}
