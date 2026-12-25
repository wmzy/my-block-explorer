import { formatGwei, formatUnits } from 'viem';
import { getLocale, t } from '@/i18n/locale';

export function formatFixedDecimals(
  value: bigint,
  decimals: number,
  fractionDigits: number,
): string | null {
  if (!Number.isInteger(fractionDigits) || fractionDigits < 0) return null;
  if (!Number.isFinite(decimals) || !Number.isInteger(decimals) || decimals < 0) return null;

  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  let scaled: bigint;
  if (decimals >= fractionDigits) {
    const unit = 10n ** BigInt(decimals - fractionDigits);
    scaled = (magnitude + unit / 2n) / unit;
  } else {
    scaled = magnitude * 10n ** BigInt(fractionDigits - decimals);
  }
  const scale = 10n ** BigInt(fractionDigits);
  const whole = scaled / scale;
  const fraction = scaled % scale;
  const fractionText = fraction.toString().padStart(fractionDigits, '0');
  return `${negative ? '-' : ''}${whole}${fractionDigits > 0 ? `.${fractionText}` : ''}`;
}

export function formatValueAmount(wei: bigint, decimals: number): string {
  if (wei === 0n) return '0';
  const shown = formatFixedDecimals(wei, decimals, 4);
  if (shown === null) return wei.toString();
  const floorUnit = 10n ** BigInt(Math.max(decimals - 4, 0));
  if (wei < floorUnit) return '<0.0001';
  return shown;
}

export function formatValue(wei: bigint, symbol: string, decimals = 18): string {
  return `${formatValueAmount(wei, decimals)} ${symbol}`;
}

export function formatRawUnits(
  value: bigint | string,
  decimals: number | null | undefined,
  symbol?: string | null,
): string {
  const amount =
    decimals != null ? formatUnits(BigInt(value), decimals) : value.toString();
  return symbol != null ? `${amount} ${symbol}` : amount;
}

export function formatGasPrice(value: bigint | string): string {
  return formatFixedDecimals(BigInt(value), 9, 2) ?? '0.00';
}

export function formatGweiLabel(wei: bigint): string {
  return `${formatGwei(wei)} gwei`;
}

export function formatTokenAmount(
  value: bigint | string,
  decimals: number = 18,
  displayDecimals = 4,
): string {
  const amount = BigInt(value);
  if (amount === 0n) return (0).toFixed(displayDecimals);
  const shown = formatFixedDecimals(amount, decimals, displayDecimals);
  if (shown === null) return amount.toString();
  if (/^0*\.?0*$/.test(shown)) {
    return displayDecimals === 0 ? '<1' : `<0.${'0'.repeat(displayDecimals - 1)}1`;
  }
  return shown;
}

// Below the 4-decimal floor of formatValueAmount an amount collapses to "<0.0001";
// for a delta or a before/after pair keep three significant digits there.
export function formatAmountPrecise(magnitude: bigint, decimals: number): string {
  if (magnitude === 0n) return '0';
  const floor = 10n ** BigInt(Math.max(decimals - 4, 0));
  if (magnitude >= floor) {
    return formatFixedDecimals(magnitude, decimals, 4) ?? magnitude.toString();
  }
  const width = decimals + 1;
  const digits = magnitude.toString().padStart(width, '0');
  const end = Math.min(digits.search(/[1-9]/) + 3, width);
  let kept = digits.slice(0, end);
  if (end < width && digits[end] >= '5') {
    kept = (BigInt(kept) + 1n).toString().padStart(end, '0');
  }
  const full = kept.padEnd(width, '0');
  const whole = full.slice(0, full.length - decimals) || '0';
  const fraction = full.slice(full.length - decimals).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

export function formatValuePrecise(wei: bigint, symbol: string, decimals = 18): string {
  return `${formatAmountPrecise(wei, decimals)} ${symbol}`;
}

export function truncateMiddle(s: string, lead: number, tail: number): string {
  if (s.length <= lead + tail + 3) return s;
  return `${s.slice(0, lead)}...${s.slice(-tail)}`;
}

export function cellText(value: string | null | undefined, fallback = 'N/A'): string {
  return value ? truncateMiddle(value, 8, 6) : fallback;
}

export function shortTokenId(id: string): string {
  return id.length > 16 ? `${id.slice(0, 8)}...${id.slice(-8)}` : id;
}

export function formatAddress(address: string, length = 6): string {
  if (!address || address.length < 10) return address;
  return truncateMiddle(address, length + 2, length);
}

export function formatHash(hash: string, length = 8): string {
  return formatAddress(hash, length);
}

const groupDigits = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function formatNumber(value: number | string | bigint): string {
  if (typeof value === 'bigint') return formatBigInt(value);
  return new Intl.NumberFormat('en-US').format(Number(value));
}

export function formatBigInt(value: bigint): string {
  return groupDigits(value.toString());
}

export function formatDecimalString(value: string): string {
  try {
    return formatBigInt(BigInt(value));
  } catch {
    return value;
  }
}

export const formatGasString = formatDecimalString;

type NativeFractionStyle = 'trim' | 'fixed4' | 'round4';

type FormatNativeDisplayOptions = {
  symbol?: string;
  fraction?: NativeFractionStyle;
  grouped?: boolean;
  floor?: boolean;
};

export function formatNativeDisplay(
  wei: bigint,
  decimals: number,
  options: FormatNativeDisplayOptions = {},
): string {
  const { symbol, fraction = 'trim', grouped = false, floor = true } = options;
  const suffix = symbol === undefined ? '' : ` ${symbol}`;
  if (wei === 0n) return `0${suffix}`;
  if (floor && wei > 0n && decimals >= 4 && wei < 10n ** BigInt(decimals - 4)) {
    return `<0.0001${suffix}`;
  }

  const applyGrouping = (text: string): string => {
    if (!grouped) return text;
    const [intPart, ...rest] = text.split('.');
    return rest.length > 0 ? `${groupDigits(intPart)}.${rest.join('.')}` : groupDigits(intPart);
  };

  if (fraction === 'round4') {
    const shown = formatFixedDecimals(wei, decimals, 4);
    if (shown === null) return `${wei.toString()}${suffix}`;
    return `${applyGrouping(shown)}${suffix}`;
  }

  const unit = 10n ** BigInt(decimals);
  const negative = wei < 0n;
  const magnitude = negative ? -wei : wei;
  const whole = magnitude / unit;
  const fractionDigits = (magnitude % unit).toString().padStart(decimals, '0');

  if (fraction === 'fixed4') {
    const fixed = fractionDigits.slice(0, 4).padEnd(4, '0');
    return `${negative ? '-' : ''}${applyGrouping(`${whole}.${fixed}`)}${suffix}`;
  }

  const trimmed = fractionDigits.replace(/0+$/, '');
  const body = trimmed === '' ? `${whole}` : `${whole}.${trimmed}`;
  return `${negative ? '-' : ''}${applyGrouping(body)}${suffix}`;
}

export function formatPercentage(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}%`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes === 0) return '0 Bytes';
  if (bytes < 0) return '—';
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1);
  return `${Math.round((bytes / Math.pow(1024, i)) * 100) / 100} ${sizes[i]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 60) return t('time.duration.seconds', { seconds });
  if (seconds < 3600) {
    return t('time.duration.minutesSeconds', {
      minutes: Math.floor(seconds / 60),
      seconds: seconds % 60,
    });
  }
  if (seconds < 86400) {
    return t('time.duration.hoursMinutes', {
      hours: Math.floor(seconds / 3600),
      minutes: Math.floor((seconds % 3600) / 60),
    });
  }
  return t('time.duration.daysHours', {
    days: Math.floor(seconds / 86400),
    hours: Math.floor((seconds % 86400) / 3600),
  });
}

export function formatRelativeTime(timestamp: Date | string | number): string {
  const now = new Date();
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < -1) {
    return t('time.relative.in', { duration: formatDuration(-diffInSeconds) });
  }
  if (diffInSeconds < 60) return t('time.relative.justNow');
  if (diffInSeconds < 3600) {
    return t('time.relative.minutesAgo', { minutes: Math.floor(diffInSeconds / 60) });
  }
  if (diffInSeconds < 86400) {
    return t('time.relative.hoursAgo', { hours: Math.floor(diffInSeconds / 3600) });
  }
  if (diffInSeconds < 2592000) {
    return t('time.relative.daysAgo', { days: Math.floor(diffInSeconds / 86400) });
  }

  return date.toLocaleDateString(getLocale() === 'zh-CN' ? 'zh-CN' : 'en-US');
}

export function formatDateTime(timestamp: Date | string | number | null | undefined): string {
  if (timestamp === null || timestamp === undefined || timestamp === '') return '—';
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(getLocale() === 'zh-CN' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
