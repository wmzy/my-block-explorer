import { readStorageItem, writeStorageItem } from '@/util/storageAccess';
import { VALUE_UNIT_STORAGE_KEY } from '@/util/storageKeys';
import { formatValueAmount } from '@/util/format';

export { VALUE_UNIT_STORAGE_KEY };

type UnitPreference = 'native' | 'gwei' | 'wei';

const listeners = new Set<() => void>();

let lastWritten: UnitPreference | null = null;

export function getValueUnit(): UnitPreference {
  const raw = readStorageItem(VALUE_UNIT_STORAGE_KEY);
  if (raw === 'gwei' || raw === 'wei') return raw;
  if (raw === null) return lastWritten ?? 'native';
  return 'native';
}

export function setValueUnit(unit: UnitPreference): void {
  lastWritten = unit;
  writeStorageItem(VALUE_UNIT_STORAGE_KEY, unit);
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeValueUnit(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const GWEI_IN_WEI = 10n ** 9n;

export const GWEI = 1_000_000_000;

const groupedInteger = new Intl.NumberFormat('en-US');

type FormattedValue = {
  text: string;
  unitLabel: string;
};

export function formatValueByUnit(
  valueWei: bigint,
  chain: { decimals: number; symbol: string },
  unit: UnitPreference,
): FormattedValue {
  if (unit === 'native') {
    const { symbol, decimals } = chain;
    return { text: `${formatValueAmount(valueWei, decimals)} ${symbol}`, unitLabel: symbol };
  }
  const wholeUnits = unit === 'wei' ? valueWei : valueWei / GWEI_IN_WEI;
  return { text: `${groupedInteger.format(wholeUnits)} ${unit}`, unitLabel: unit };
}
