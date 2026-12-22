export function normalizeTransactionType(txType: unknown): number {
  if (typeof txType === 'number') return txType;
  if (txType === 'eip2930') return 1;
  if (txType === 'eip1559') return 2;
  if (txType === 'eip4844') return 3;
  if (txType === 'eip7702') return 4;
  if (txType === 'legacy' || txType === undefined || txType === null) return 0;
  const parsed = Number(txType);
  return Number.isFinite(parsed) ? parsed : 0;
}
