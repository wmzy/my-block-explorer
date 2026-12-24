import { css, cx } from '@linaria/core';
import { useSyncExternalStore } from 'react';

import { getValueUnit, setValueUnit, subscribeValueUnit } from '@/util/units';
import { t, useLocale } from '@/i18n';

const toggleGroupStyle = css`
  display: inline-flex;
  gap: var(--haze-space-1);
  padding: var(--haze-space-1);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  background: var(--haze-color-bg-subtle);
`;

const segmentStyle = css`
  border: none;
  background: transparent;
  padding: var(--haze-space-1) var(--haze-space-2);
  border-radius: var(--haze-radius-md);
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text-muted);
  cursor: pointer;
  white-space: nowrap;

  &:hover {
    color: var(--haze-color-text);
  }

  &[aria-pressed='true'] {
    background: var(--haze-color-bg);
    color: var(--haze-color-text);
    box-shadow: inset 0 0 0 1px var(--haze-color-border);
  }
`;

export function UnitToggle({ symbol, className }: { symbol: string; className?: string }) {
  useLocale();
  const unit = useSyncExternalStore(subscribeValueUnit, getValueUnit);
  const options = [
    { unit: 'native', label: symbol },
    { unit: 'gwei', label: 'Gwei' },
    { unit: 'wei', label: 'Wei' },
  ] as const;

  return (
    <span className={cx(toggleGroupStyle, className)} role="group" aria-label={t('ui.unit.label')}>
      {options.map(({ unit: optionUnit, label }) => (
        <button
          key={optionUnit}
          type="button"
          className={segmentStyle}
          aria-pressed={unit === optionUnit}
          onClick={() => setValueUnit(optionUnit)}
        >
          {label}
        </button>
      ))}
    </span>
  );
}
