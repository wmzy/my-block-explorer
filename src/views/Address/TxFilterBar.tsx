import { css, cx } from '@linaria/core';
import { ChevronIcon } from '@/components/ui/ChevronIcon';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useSignaturesBatched } from '@/services/signatures';
import type { SignatureOutcome } from '@/services/signatures';
import { checkAddressValidity } from '@/util/addressValidity';
import { t, useLocale } from '@/i18n';

type TxFilterValues = {
  from: string;
  to: string;
  min: string;
  max: string;
  method: string;
};

type TxFilterFieldErrors = Partial<Record<'from' | 'to' | 'min' | 'max' | 'method', string>>;

const WEI_AMOUNT_RE = /^\d+$/;
const SELECTOR_RE = /^0x[0-9a-fA-F]{8}$/;

const addressFieldError = (raw: string): string | undefined => {
  const verdict = checkAddressValidity(raw);
  if (verdict.valid) return undefined;
  return verdict.tier === 'format'
    ? t('addressActivity.filter.error.addressFormat')
    : t('addressActivity.filter.error.addressChecksum');
};

export const validateTxFilterValues = (values: TxFilterValues): TxFilterFieldErrors => {
  const errors: TxFilterFieldErrors = {};
  if (values.from !== '') {
    const error = addressFieldError(values.from);
    if (error !== undefined) errors.from = error;
  }
  if (values.to !== '') {
    const error = addressFieldError(values.to);
    if (error !== undefined) errors.to = error;
  }
  if (values.min !== '' && !WEI_AMOUNT_RE.test(values.min)) {
    errors.min = t('addressActivity.filter.error.amount');
  }
  if (values.max !== '' && !WEI_AMOUNT_RE.test(values.max)) {
    errors.max = t('addressActivity.filter.error.amount');
  }
  if (values.method !== '' && !SELECTOR_RE.test(values.method)) {
    errors.method = t('addressActivity.filter.error.selector');
  }
  return errors;
};

export const distinctRowSelectors = (rows: readonly { selector?: string | null }[]): string[] => {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const row of rows) {
    if (typeof row.selector !== 'string' || row.selector === '') continue;
    const selector = row.selector.toLowerCase();
    if (!seen.has(selector)) {
      seen.add(selector);
      ordered.push(selector);
    }
  }
  return ordered;
};

export const selectorChipLabel = (
  selector: string,
  outcome: SignatureOutcome | undefined,
): string => {
  if (outcome !== undefined && 'signatures' in outcome && outcome.signatures.length > 0) {
    const first = outcome.signatures[0];
    const parenIndex = first.indexOf('(');
    return parenIndex > 0 ? first.slice(0, parenIndex) : first;
  }
  return selector;
};

type TxFilterBarProps = {
  open: boolean;
  onToggle: () => void;
  values: TxFilterValues;
  urlParamCount: number;
  onApply: (next: TxFilterValues) => void;
  onClear: () => void;
  selectorOptions?: readonly string[];
};

const containerStyle = css`
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  margin-bottom: var(--haze-space-4);
  overflow: hidden;
`;

const headerStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  width: 100%;
  padding: var(--haze-space-3) var(--haze-space-4);
  background: none;
  border: none;
  cursor: pointer;
  user-select: none;
  color: var(--haze-color-text);
  font-size: var(--haze-text-sm);
  font-weight: 600;
  transition: background-color 150ms ease;

  &:hover {
    background: var(--haze-color-bg-subtle);
  }
`;

const chevronStyle = css`
  width: 16px;
  height: 16px;
  margin-left: auto;
  color: var(--haze-color-text-muted);
  transition: transform 200ms ease;
  flex-shrink: 0;
`;

const chevronExpandedStyle = css`
  transform: rotate(180deg);
`;

const bodyStyle = css`
  padding: var(--haze-space-4);
  border-top: 1px solid var(--haze-color-border);
`;

const fieldsGridStyle = css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--haze-space-3);
`;

const fieldGroupStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  min-width: 0;
`;

const labelStyle = css`
  font-size: var(--haze-text-xs);
  font-weight: 600;
  color: var(--haze-color-text-secondary);
`;

const inputStyle = css`
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  font-size: var(--haze-text-sm);
  font-family: var(--haze-font-mono);
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text);
  width: 100%;
  transition: border-color 150ms ease;

  &:focus {
    outline: none;
    border-color: var(--haze-color-primary);
  }
`;

const inputErrorStyle = css`
  border-color: var(--haze-color-danger);

  &:focus {
    border-color: var(--haze-color-danger);
  }
`;

const fieldErrorStyle = css`
  margin: 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-danger);
`;

const fieldHintStyle = css`
  margin: 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const chipRowStyle = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-1);
`;

const chipStyle = css`
  padding: 0 var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  background: var(--haze-color-bg-subtle);
  font-size: var(--haze-text-xs);
  line-height: 20px;
  font-family: var(--haze-font-mono);
  color: var(--haze-color-text);
  cursor: pointer;
  white-space: nowrap;
  transition:
    border-color 150ms ease,
    background-color 150ms ease;

  &:hover {
    border-color: var(--haze-color-primary);
    background: var(--haze-color-primary-subtle);
  }
`;

const scopeLineStyle = css`
  margin: var(--haze-space-3) 0 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const actionsRowStyle = css`
  display: flex;
  gap: var(--haze-space-2);
  margin-top: var(--haze-space-3);
`;

export function TxFilterBar({
  open,
  onToggle,
  values,
  urlParamCount,
  onApply,
  onClear,
  selectorOptions,
}: TxFilterBarProps) {
  useLocale();
  const [draft, setDraft] = useState<TxFilterValues>(values);
  const { from, to, min, max, method } = values;
  useEffect(() => {
    setDraft({ from, to, min, max, method });
  }, [from, to, min, max, method]);

  const chips = selectorOptions ?? [];
  const signatureOutcomes = useSignaturesBatched(chips);

  const errors = validateTxFilterValues(draft);
  const hasErrors = Object.keys(errors).length > 0;

  const setField = (field: keyof TxFilterValues) => (value: string) => {
    setDraft(prev => ({ ...prev, [field]: value }));
  };

  const handleApply = () => {
    if (hasErrors) return;
    onApply(draft);
  };

  const handleClear = () => {
    setDraft({ from: '', to: '', min: '', max: '', method: '' });
    onClear();
  };

  const handleToggleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onToggle();
    }
  };

  const textField = (opts: {
    field: string;
    label: string;
    testId: string;
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    error?: string;
    numeric?: boolean;
    hint?: string;
  }) => (
    <div className={fieldGroupStyle}>
      <label htmlFor={`tx-filter-${opts.field}`} className={labelStyle}>
        {opts.label}
      </label>
      <input
        id={`tx-filter-${opts.field}`}
        type="text"
        inputMode={opts.numeric ? 'numeric' : undefined}
        className={cx(inputStyle, opts.error !== undefined && inputErrorStyle)}
        value={opts.value}
        onChange={e => opts.onChange(e.target.value)}
        placeholder={opts.placeholder}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={opts.error !== undefined ? true : undefined}
        data-testid={opts.testId}
      />
      {opts.error !== undefined ? (
        <p className={fieldErrorStyle} data-testid={`${opts.testId}-error`}>
          {opts.error}
        </p>
      ) : opts.hint !== undefined ? (
        <p className={fieldHintStyle}>{opts.hint}</p>
      ) : null}
    </div>
  );

  const addressInput = (field: 'from' | 'to', label: string, testId: string) =>
    textField({
      field,
      label,
      testId,
      value: draft[field],
      onChange: setField(field),
      placeholder: '0x…',
      error: errors[field],
    });

  const valueInput = (field: 'min' | 'max', label: string, testId: string) =>
    textField({
      field,
      label,
      testId,
      value: draft[field],
      onChange: setField(field),
      placeholder: t('addressActivity.filter.weiPlaceholder'),
      error: errors[field],
      numeric: true,
      hint: t('addressActivity.filter.weiHint'),
    });

  const methodField = (
    <div className={fieldGroupStyle}>
      <label htmlFor="tx-filter-method" className={labelStyle}>
        {t('addressActivity.filter.field.method')}
      </label>
      <input
        id="tx-filter-method"
        type="text"
        className={cx(inputStyle, errors.method !== undefined && inputErrorStyle)}
        value={draft.method}
        onChange={e => setField('method')(e.target.value)}
        placeholder="0x…"
        spellCheck={false}
        autoComplete="off"
        aria-invalid={errors.method !== undefined ? true : undefined}
        data-testid="tx-filter-method"
      />
      {errors.method !== undefined ? (
        <p className={fieldErrorStyle} data-testid="tx-filter-method-error">
          {errors.method}
        </p>
      ) : (
        <p className={fieldHintStyle}>{t('addressActivity.filter.methodHint')}</p>
      )}
      {chips.length > 0 && (
        <div className={chipRowStyle} data-testid="tx-filter-method-chips">
          {chips.map(selector => (
            <button
              type="button"
              key={selector}
              className={chipStyle}
              title={selector}
              onClick={() => setField('method')(selector)}
              data-testid={`tx-filter-method-chip-${selector}`}
            >
              {selectorChipLabel(selector, signatureOutcomes[selector])}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className={containerStyle} data-testid="tx-filter-bar">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={handleToggleKeyDown}
        className={headerStyle}
        data-testid="tx-filter-toggle"
      >
        {t('addressActivity.filter.toggle')}
        {urlParamCount > 0 && (
          <span data-testid="tx-filter-count">
            <Badge variant="info" size="sm">
              {urlParamCount}
            </Badge>
          </span>
        )}
        <ChevronIcon className={cx(chevronStyle, open && chevronExpandedStyle)} />
      </div>
      {open && (
        <div className={bodyStyle}>
          <div className={fieldsGridStyle}>
            {addressInput('from', t('addressActivity.filter.field.from'), 'tx-filter-from')}
            {addressInput('to', t('addressActivity.filter.field.to'), 'tx-filter-to')}
            {valueInput('min', t('addressActivity.filter.field.min'), 'tx-filter-min')}
            {valueInput('max', t('addressActivity.filter.field.max'), 'tx-filter-max')}
            {methodField}
          </div>
          <p className={scopeLineStyle} data-testid="tx-filter-scope">
            {t('addressActivity.filter.scope')}
          </p>
          <div className={actionsRowStyle}>
            <Button
              size="sm"
              onClick={handleApply}
              disabled={hasErrors}
              title={hasErrors ? t('addressActivity.filter.fixFirst') : undefined}
              data-testid="tx-filter-apply"
            >
              {t('addressActivity.filter.apply')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleClear}
              data-testid="tx-filter-clear"
            >
              {t('addressActivity.filter.clear')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
