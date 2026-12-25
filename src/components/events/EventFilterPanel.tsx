import { css, cx } from '@linaria/core';
import type { AbiEvent } from 'viem';
import { t, useLocale } from '@/i18n';
import { useState, useCallback, useMemo } from 'react';
import { Collapsible } from '@/components/ui/Collapsible';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { parseStrictInteger } from '@/util/validation';

export type EventFilterState = {
  eventName?: string;
  fromBlock?: number;
  toBlock?: number;
  abiFilters?: Record<string, string>;
};

type EventFilterPanelProps = {
  abiEvents: AbiEvent[];
  initialFilters?: EventFilterState;
  onApply: (filters: EventFilterState) => void;
  onFiltersChange?: (filters: EventFilterState) => void;
  disabled?: boolean;
};

const containerStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-4);
`;

const rowStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
`;

const fieldGroupStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
`;

const labelStyle = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-medium);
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
  min-width: 120px;
  transition: border-color 150ms ease;

  &:focus {
    outline: none;
    border-color: var(--haze-color-primary);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const selectStyle = css`
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  font-size: var(--haze-text-sm);
  font-family: var(--haze-font-mono);
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text);
  min-width: 120px;
  transition: border-color 150ms ease;
  cursor: pointer;

  &:focus {
    outline: none;
    border-color: var(--haze-color-primary);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const buttonGroupStyle = css`
  display: flex;
  gap: var(--haze-space-2);
  margin-left: auto;
`;

const dynamicFieldsRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  padding-top: var(--haze-space-3);
  border-top: 1px solid var(--haze-color-border);
`;

const indexedDot = css`
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--haze-color-primary);
  margin-left: var(--haze-space-1);
  vertical-align: middle;
`;

const fullSetHintStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
`;

const blockBound = (raw: string): number | undefined =>
  raw === '' ? undefined : (parseStrictInteger(raw) ?? undefined);

export function EventFilterPanel({
  abiEvents,
  initialFilters = {},
  onApply,
  onFiltersChange,
  disabled = false,
}: EventFilterPanelProps) {
  useLocale();
  const [eventName, setEventName] = useState<string>(initialFilters.eventName ?? '');
  const [fromBlock, setFromBlock] = useState<string>(initialFilters.fromBlock?.toString() ?? '');
  const [toBlock, setToBlock] = useState<string>(initialFilters.toBlock?.toString() ?? '');
  const [abiFilters, setAbiFilters] = useState<Record<string, string>>(
    initialFilters.abiFilters ?? {},
  );

  const selectedEvent = useMemo(() => {
    return abiEvents.find(e => e.name === eventName);
  }, [abiEvents, eventName]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (eventName) count++;
    if (fromBlock) count++;
    if (toBlock) count++;
    count += Object.values(abiFilters).filter(v => v !== '').length;
    return count;
  }, [eventName, fromBlock, toBlock, abiFilters]);

  const handleApply = useCallback(() => {
    const filters: EventFilterState = {
      eventName: eventName || undefined,
      fromBlock: blockBound(fromBlock),
      toBlock: blockBound(toBlock),
      abiFilters: Object.keys(abiFilters).length > 0 ? abiFilters : undefined,
    };
    onApply(filters);
  }, [eventName, fromBlock, toBlock, abiFilters, onApply]);

  const handleClear = useCallback(() => {
    setEventName('');
    setFromBlock('');
    setToBlock('');
    setAbiFilters({});
    onApply({});
    onFiltersChange?.({});
  }, [onApply, onFiltersChange]);

  const emitFiltersChange = useCallback(
    (next: { eventName: string; fromBlock: string; toBlock: string; abiFilters: Record<string, string> }) => {
      onFiltersChange?.({
        eventName: next.eventName || undefined,
        fromBlock: blockBound(next.fromBlock),
        toBlock: blockBound(next.toBlock),
        abiFilters: next.abiFilters,
      });
    },
    [onFiltersChange],
  );

  const applyBoundField = useCallback(
    (field: 'eventName' | 'fromBlock' | 'toBlock', value: string) => {
      if (field === 'eventName') setEventName(value);
      else if (field === 'fromBlock') setFromBlock(value);
      else setToBlock(value);
      emitFiltersChange({
        eventName: field === 'eventName' ? value : eventName,
        fromBlock: field === 'fromBlock' ? value : fromBlock,
        toBlock: field === 'toBlock' ? value : toBlock,
        abiFilters,
      });
    },
    [eventName, fromBlock, toBlock, abiFilters, emitFiltersChange],
  );

  const handleAbiFilterChange = useCallback(
    (paramName: string, value: string) => {
      setAbiFilters(prev => {
        const updated = { ...prev };
        if (value === '') {
          delete updated[paramName];
        } else {
          updated[paramName] = value;
        }
        return updated;
      });
      emitFiltersChange({
        eventName,
        fromBlock,
        toBlock,
        abiFilters: { ...abiFilters, [paramName]: value },
      });
    },
    [eventName, fromBlock, toBlock, abiFilters, emitFiltersChange],
  );

  const renderAbiField = (input: AbiEvent['inputs'][number]) => {
    if (!input.name || input.type.endsWith('[]')) return null;

    const name: string = input.name;
    const value = abiFilters[name] ?? '';
    const isIndexed = input.indexed ?? false;

    if (input.type === 'bool') {
      return (
        <div key={name} className={fieldGroupStyle}>
          <label htmlFor={`abi-filter-${name}`} className={labelStyle}>
            {name}
            {isIndexed && <span className={indexedDot} />}
            <span
              style={{
                fontSize: 'var(--haze-text-xs)',
                marginLeft: 'var(--haze-space-1)',
                opacity: 0.7,
              }}
            >
              {input.type}
            </span>
          </label>
          <select
            id={`abi-filter-${name}`}
            className={selectStyle}
            value={value}
            onChange={e => handleAbiFilterChange(name, e.target.value)}
            disabled={disabled}
          >
            <option value="">{t('contractEvents.filter.optionAll')}</option>
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
        </div>
      );
    }

    const isNumeric = /^u?int\d*$/.test(input.type);
    const isAddress = input.type === 'address';
    const isBytes = /^bytes\d*$/.test(input.type);

    const placeholder =
      isAddress || isBytes
        ? '0x...'
        : isNumeric
          ? t('contractEvents.filter.placeholderNumeric')
          : t('contractEvents.filter.placeholderText');

    return (
      <div key={name} className={fieldGroupStyle}>
        <label htmlFor={`abi-filter-${name}`} className={labelStyle}>
          {name}
          {isIndexed && <span className={indexedDot} />}
          <span
            style={{
              fontSize: 'var(--haze-text-xs)',
              marginLeft: 'var(--haze-space-1)',
              opacity: 0.7,
            }}
          >
            {input.type}
          </span>
        </label>
        <input
          id={`abi-filter-${name}`}
          type={isNumeric ? 'number' : 'text'}
          className={inputStyle}
          value={value}
          onChange={e => handleAbiFilterChange(name, e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
        />
      </div>
    );
  };

  return (
    <Collapsible
      title={t('contractEvents.filter.title')}
      defaultExpanded={true}
      badge={
        activeFilterCount > 0 ? (
          <Badge variant="info" size="sm">
            {activeFilterCount}
          </Badge>
        ) : undefined
      }
    >
      <div className={containerStyle}>
        <div className={rowStyle}>
          <div className={fieldGroupStyle}>
            <label htmlFor="event-name" className={labelStyle}>
              {t('contractEvents.filter.eventType')}
            </label>
            <select
              id="event-name"
              className={selectStyle}
              value={eventName}
              onChange={e => applyBoundField('eventName', e.target.value)}
              disabled={disabled}
            >
              <option value="">{t('contractEvents.filter.allEvents')}</option>
              {abiEvents.map(event => (
                <option key={event.name} value={event.name}>
                  {event.name}
                </option>
              ))}
            </select>
          </div>

          <div className={fieldGroupStyle}>
            <label htmlFor="from-block" className={labelStyle}>
              {t('contractEvents.filter.fromBlock')}
            </label>
            <input
              id="from-block"
              type="number"
              className={inputStyle}
              value={fromBlock}
              onChange={e => applyBoundField('fromBlock', e.target.value)}
              placeholder={t('contractEvents.filter.fromBlockPlaceholder')}
              disabled={disabled}
              min="0"
            />
          </div>

          <div className={fieldGroupStyle}>
            <label htmlFor="to-block" className={labelStyle}>
              {t('contractEvents.filter.toBlock')}
            </label>
            <input
              id="to-block"
              type="number"
              className={inputStyle}
              value={toBlock}
              onChange={e => applyBoundField('toBlock', e.target.value)}
              placeholder={t('contractEvents.filter.toBlockPlaceholder')}
              disabled={disabled}
              min="0"
            />
          </div>

          <div className={cx(fieldGroupStyle, buttonGroupStyle)}>
            <label className={labelStyle}>&nbsp;</label>
            <Button variant="primary" size="sm" onClick={handleApply} disabled={disabled}>
              {t('contractEvents.filter.apply')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleClear}
              disabled={disabled || activeFilterCount === 0}
            >
              {t('contractEvents.filter.clear')}
            </Button>
          </div>
        </div>

        {selectedEvent && selectedEvent.inputs.length > 0 && (
          <div className={dynamicFieldsRow}>
            {selectedEvent.inputs.filter(input => !input.type.endsWith('[]')).map(renderAbiField)}
          </div>
        )}

        <span className={fullSetHintStyle}>{t('contractEvents.filter.fullSetHint')}</span>
      </div>
    </Collapsible>
  );
}
