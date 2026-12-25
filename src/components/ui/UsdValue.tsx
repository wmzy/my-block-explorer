import { css } from '@linaria/core';

import type { UsdPriceSnapshot } from '@/services/prices';
import { t, useLocale } from '@/i18n';

const MAX_PRICE_AGE_MS = 10 * 60 * 1000;

const usdValueStyle = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

const standardUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const subCentUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatUsd(usd: number): string {
  if (usd >= 1_000_000) return compactUsd.format(usd);
  if (usd > 0 && usd < 0.01) return subCentUsd.format(usd);
  return standardUsd.format(usd);
}

const ageText = (ageMs: number): string => {
  if (ageMs < 60_000) {
    return t('time.usd.secondsAgo', { seconds: Math.floor(ageMs / 1000) });
  }
  if (ageMs < 60 * 60_000) {
    return t('time.usd.minutesAgo', { minutes: Math.floor(ageMs / 60_000) });
  }
  return t('time.usd.hoursAgo', { hours: Math.floor(ageMs / 3_600_000) });
};

export function UsdValue({
  usd,
  price,
}: {
  usd: number;
  price: UsdPriceSnapshot | null | undefined;
}) {
  useLocale();
  if (price === null || price === undefined) return null;

  const age = Date.now() - price.fetchedAt;
  if (!Number.isFinite(age) || age < 0 || age > MAX_PRICE_AGE_MS) return null;
  if (!Number.isFinite(usd)) return null;

  return (
    <span
      className={usdValueStyle}
      title={t('time.usd.tooltip', { age: ageText(age) })}
    >
      {formatUsd(usd)}
    </span>
  );
}
