import { formatNumber, formatPercentage } from './format';
import { parseDecimalBigInt } from './strictInteger';

const parseGas = (value: string | undefined | null): bigint | null =>
  value == null ? null : parseDecimalBigInt(value);

function blockGasSharePercent(
  gasUsed: string | undefined | null,
  gasLimit: string | undefined | null,
): number | null {
  const used = parseGas(gasUsed);
  const limit = parseGas(gasLimit);
  if (used === null || limit === null || limit === 0n) return null;
  return Number((used * 10000n) / limit) / 100;
}

export function gasUsageShare(
  gasUsed: string | undefined | null,
  gasLimit: string | undefined | null,
): string {
  const used = parseGas(gasUsed);
  const figure = used === null ? (gasUsed ?? '') : formatNumber(used);
  const percent = blockGasSharePercent(gasUsed, gasLimit);
  return percent === null ? figure : `${figure} (${formatPercentage(percent, 1)})`;
}

export function gasUsedPercentLabel(
  gasUsed: string | undefined | null,
  gasLimit: string | undefined | null,
): string {
  const percent = blockGasSharePercent(gasUsed, gasLimit);
  return formatPercentage(percent ?? Number.NaN, 1);
}
