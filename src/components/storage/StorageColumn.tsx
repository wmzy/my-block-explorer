import { css } from '@linaria/core';
import { useEffect, useState, type ReactNode } from 'react';
import { hexToBigInt, pad, type Hex } from 'viem';
import { clampRange, shortSlot, type ResolvedColumn } from './columnModel';
import type { StorageType } from '@/types/storage';
import { formatNumber } from '@/util/format';
import { arrayElementPlacement, slotAdd } from '@/util/storageSlots';
import { buildCastStorageCommand, buildViemReadSnippet, exprAdd } from '@/util/storageSlotCode';
import { useRefreshStorageValues, useSlotValue } from '@/services/storageValues';
import { EmptyState } from '@/components/ui/ErrorState';
import { CopyButton } from '@/components/ui/CopyButton';
import { t, useLocale } from '@/i18n';
import { copyButtonStyle, StorageMemberRow } from './StorageMemberRow';
import { StorageLeafValue } from './StorageLeafValue';

const HUGE_ARRAY = 100_000;

const columnStyle = css`
  flex: none;
  width: min(360px, 85vw);
  display: flex;
  flex-direction: column;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  overflow: hidden;
`;

const headerStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  padding: var(--haze-space-2) var(--haze-space-3);
  background: var(--haze-color-bg-muted);
  border-bottom: 1px solid var(--haze-color-border);
`;

const headerTitleStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  overflow-wrap: anywhere;
`;

const headerControlsStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
`;

const iconButtonStyle = css`
  padding: 0 var(--haze-space-2);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  background: transparent;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  cursor: pointer;
  line-height: 1.4;

  &:hover {
    color: var(--haze-color-text);
    background: var(--haze-color-bg-elevated);
  }
`;

const bodyStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
  padding: var(--haze-space-2) var(--haze-space-3);
  min-height: 0;
`;

const errorCardStyle = css`
  padding: var(--haze-space-3);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  overflow-wrap: anywhere;
`;

const lengthLineStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
`;

const lengthErrorStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-danger);
`;

const rangeStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
`;

const rangeInputStyle = css`
  width: 72px;
  padding: var(--haze-space-1) var(--haze-space-2);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);

  &:focus {
    outline: none;
    border-color: var(--haze-color-primary);
  }
`;

const rangeButtonStyle = css`
  padding: var(--haze-space-1) var(--haze-space-2);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-primary);
  background: transparent;
  border: 1px solid var(--haze-color-primary);
  border-radius: var(--haze-radius-sm);
  cursor: pointer;
  white-space: nowrap;

  &:hover {
    background: var(--haze-color-bg-elevated);
  }

  &:disabled {
    color: var(--haze-color-text-muted);
    border-color: var(--haze-color-border);
    cursor: not-allowed;
  }
`;

const mutedNoteStyle = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

type StorageColumnProps = {
  column: ResolvedColumn;
  chainId: number;
  address: string;
  lengthSlot: Hex | null;
  range: { from: number; to: number };
  onClose: () => void;
  onOpenMember: (label: string) => void;
  onOpenMappingKey: (label: string, key: string) => void;
  onOpenIndex: (index: number) => void;
  onOpenElementMappingKey: (index: number, key: string) => void;
  onRangeChange: (from: number, to: number) => void;
  typeLookup: (typeKey: string) => StorageType | null;
};

export function StorageColumn(props: StorageColumnProps) {
  const { column } = props;
  const isRoot = column.segments.length === 0;

  if (column.error !== undefined) {
    return (
      <section className={columnStyle} aria-label={column.pathLabel}>
        <ColumnHeader
          column={column}
          chainId={props.chainId}
          address={props.address}
          isRoot={isRoot}
          onClose={props.onClose}
          onRefresh={() => undefined}
        />
        <div className={errorCardStyle}>{column.error}</div>
      </section>
    );
  }

  if (column.node.kind === 'struct') {
    return <StructColumn {...props} isRoot={isRoot} />;
  }
  if (column.node.kind === 'array') {
    return column.node.fixedLength !== null ? (
      <ArrayColumn {...props} isRoot={isRoot} length={column.node.fixedLength} lengthLine={null} />
    ) : props.lengthSlot !== null ? (
      <LiveArrayColumn {...props} isRoot={isRoot} lengthSlot={props.lengthSlot} />
    ) : (
      <ArrayColumn
        {...props}
        isRoot={isRoot}
        length={undefined}
        lengthLine={
          <span className={mutedNoteStyle}>{t('contractStorage.column.lengthUnknown')}</span>
        }
      />
    );
  }
  return <LeafColumn {...props} isRoot={isRoot} />;
}

function ColumnHeader({
  column,
  chainId,
  address,
  isRoot,
  onClose,
  onRefresh,
}: {
  column: ResolvedColumn;
  chainId: number;
  address: string;
  isRoot: boolean;
  onClose: () => void;
  onRefresh: () => void;
}) {
  useLocale();
  return (
    <div className={headerStyle}>
      <div className={headerTitleStyle} title={column.pathLabel}>
        {column.pathLabel}
      </div>
      <div className={headerControlsStyle}>
        {column.slot !== null && (
          <CopyButton
            text={column.slot}
            label={t('contractStorage.column.slotLabel', { slot: shortSlot(column.slot) })}
            title={column.slot}
            className={copyButtonStyle}
          />
        )}
        {column.expr !== null && (
          <CopyButton
            text={buildViemReadSnippet({ chainId, address, slotExpr: column.expr })}
            label="viem"
            title={t('contractStorage.column.viemTitle')}
            className={copyButtonStyle}
          />
        )}
        {column.slot !== null && (
          <CopyButton
            text={buildCastStorageCommand({ address, slot: column.slot, chainId })}
            label="cast"
            title={t('contractStorage.column.castTitle')}
            className={copyButtonStyle}
          />
        )}
        <button
          type="button"
          className={iconButtonStyle}
          aria-label={t('contractStorage.column.refreshAria', { label: column.pathLabel })}
          title={t('contractStorage.column.refreshTitle')}
          onClick={onRefresh}
        >
          ⟳
        </button>
        {!isRoot && (
          <button
            type="button"
            className={iconButtonStyle}
            aria-label={t('contractStorage.column.closeAria', { label: column.pathLabel })}
            title={t('contractStorage.column.closeTitle')}
            onClick={onClose}
          >
            ✕
          </button>
        )}
      </div>
    </div>
  );
}

// The column shell shared by the struct, leaf and array columns: header (refresh over
// the column's slots) over the scrollable body.
function ColumnShell({
  props,
  slots,
  children,
}: {
  props: StorageColumnProps & { isRoot: boolean };
  slots: Hex[];
  children: ReactNode;
}) {
  const refresh = useRefreshStorageValues();
  return (
    <section className={columnStyle} aria-label={props.column.pathLabel}>
      <ColumnHeader
        column={props.column}
        chainId={props.chainId}
        address={props.address}
        isRoot={props.isRoot}
        onClose={props.onClose}
        onRefresh={() => refresh(slots)}
      />
      <div className={bodyStyle}>{children}</div>
    </section>
  );
}

function StructColumn(props: StorageColumnProps & { isRoot: boolean }) {
  const { column, typeLookup, onOpenMember, onOpenMappingKey } = props;
  const node = column.node.kind === 'struct' ? column.node : null;
  if (!node) return null;
  const slots = node.rows
    .filter(row => row.expand === 'leaf')
    .map(row => row.slot)
    .filter((slot, index, all) => all.indexOf(slot) === index);

  return (
    <ColumnShell props={props} slots={slots}>
      {node.rows.map(row => (
        <StorageMemberRow
          key={`${row.label}:${row.slot}:${row.offset}`}
          label={row.label}
          slot={row.slot}
          expr={row.expr}
          chainId={props.chainId}
          address={props.address}
          slotChip="decimal"
          offset={row.offset}
          type={row.type}
          expand={row.expand}
          typeLookup={typeLookup}
          onOpen={() => onOpenMember(row.label)}
          onOpenKey={key => onOpenMappingKey(row.label, key)}
        />
      ))}
    </ColumnShell>
  );
}

function LeafColumn(props: StorageColumnProps & { isRoot: boolean }) {
  const { column } = props;
  const node = column.node.kind === 'leaf' ? column.node : null;
  if (!node) return null;
  return (
    <ColumnShell props={props} slots={[node.slot]}>
      <StorageLeafValue slot={node.slot} offset={0} type={node.type} />
    </ColumnShell>
  );
}

function LiveArrayColumn(props: StorageColumnProps & { isRoot: boolean; lengthSlot: Hex }) {
  const state = useSlotValue(props.lengthSlot);
  if (state.status === 'ok' && state.value !== null) {
    const length = Number(hexToBigInt(pad(state.value, { size: 32 })));
    const effective = length > HUGE_ARRAY ? HUGE_ARRAY : length;
    return (
      <ArrayColumn
        {...props}
        length={effective}
        lengthLine={(
          <span className={lengthLineStyle}>
            {length > HUGE_ARRAY
              ? t('contractStorage.column.lengthHuge', {
                  length,
                  count: formatNumber(HUGE_ARRAY),
                })
              : t('contractStorage.column.length', { length })}
          </span>
        )}
      />
    );
  }
  if (state.status === 'error') {
    return (
      <ArrayColumn
        {...props}
        length={undefined}
        lengthLine={(
          <span className={lengthErrorStyle} title={state.error ?? undefined}>
            {t('contractStorage.column.lengthReadFailed')}
          </span>
        )}
      />
    );
  }
  return (
    <ArrayColumn
      {...props}
      length={undefined}
      lengthLine={
        <span className={lengthLineStyle}>{t('contractStorage.column.lengthLoading')}</span>
      }
    />
  );
}

function ArrayColumn(
  props: StorageColumnProps & {
    isRoot: boolean;
    length: number | undefined;
    lengthLine: ReactNode;
  },
) {
  const { column, range, length, lengthLine, typeLookup } = props;
  const node = column.node;
  if (node.kind !== 'array') return null;
  const renderRange = clampRange(range.from, range.to, length ?? Number.MAX_SAFE_INTEGER);

  const elementType = node.elementType;
  const elementBytes = elementType === null ? 0 : Number(elementType.numberOfBytes);
  const placementOk = elementType !== null && Number.isInteger(elementBytes) && elementBytes >= 1;

  const refreshSlots: Hex[] = [];
  if (node.fixedLength === null && props.lengthSlot !== null) refreshSlots.push(props.lengthSlot);
  if (placementOk && elementType !== null) {
    for (let idx = renderRange.from; idx < renderRange.to; idx += 1) {
      const placement = arrayElementPlacement(idx, elementBytes);
      const slot = slotAdd(node.dataSlot, BigInt(placement.slotDelta));
      if (!refreshSlots.includes(slot)) refreshSlots.push(slot);
    }
  }

  return (
    <ColumnShell props={props} slots={refreshSlots}>
      <>
        {lengthLine}
        {elementType === null ? (
          <span className={mutedNoteStyle}>
            {t('contractStorage.column.unknownElementType')}
          </span>
        ) : (
          <>
            <RangeControls
              range={renderRange}
              length={length}
              onRangeChange={props.onRangeChange}
            />
            {renderRange.to === 0 ? (
              <EmptyState message={t('contractStorage.column.emptyArray')} />
            ) : (
              Array.from({ length: renderRange.to - renderRange.from }, (_, i) => {
                const idx = renderRange.from + i;
                const placement = placementOk
                  ? arrayElementPlacement(idx, elementBytes)
                  : { slotDelta: 0, offset: 0 };
                return (
                  <StorageMemberRow
                    key={idx}
                    label={`[${idx}]`}
                    slot={slotAdd(node.dataSlot, BigInt(placement.slotDelta))}
                    expr={exprAdd(node.dataExpr, BigInt(placement.slotDelta))}
                    chainId={props.chainId}
                    address={props.address}
                    slotChip={placementOk ? 'none' : 'hex'}
                    offset={placement.offset}
                    type={elementType}
                    typeLookup={typeLookup}
                    onOpen={() => props.onOpenIndex(idx)}
                    onOpenKey={key => props.onOpenElementMappingKey(idx, key)}
                  />
                );
              })
            )}
          </>
        )}
      </>
    </ColumnShell>
  );
}

function RangeControls({
  range,
  length,
  onRangeChange,
}: {
  range: { from: number; to: number };
  length: number | undefined;
  onRangeChange: (from: number, to: number) => void;
}) {
  useLocale();
  const [fromText, setFromText] = useState(String(range.from));
  const [toText, setToText] = useState(String(range.to));

  useEffect(() => {
    setFromText(String(range.from));
    setToText(String(range.to));
  }, [range.from, range.to]);

  const span = range.to - range.from;

  const commit = (nextFrom: string, nextTo: string) => {
    const from = Number(nextFrom);
    const to = Number(nextTo);
    if (nextFrom === '' || nextTo === '' || !Number.isInteger(from) || !Number.isInteger(to)) {
      setFromText(String(range.from));
      setToText(String(range.to));
      return;
    }
    const clamped = clampRange(from, to, length ?? Number.MAX_SAFE_INTEGER);
    onRangeChange(clamped.from, clamped.to);
  };

  const commitBounds = () => commit(fromText, toText);
  const commitOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitBounds();
    }
  };

  return (
    <div className={rangeStyle}>
      <button
        type="button"
        className={rangeButtonStyle}
        disabled={range.from <= 0}
        onClick={() => commit(String(range.from - span), String(range.to - span))}
      >
        {t('contractStorage.column.prev')}
      </button>
      <input
        className={rangeInputStyle}
        type="number"
        min={0}
        aria-label={t('contractStorage.column.rangeStartAria')}
        value={fromText}
        onChange={e => setFromText(e.target.value)}
        onBlur={commitBounds}
        onKeyDown={commitOnEnter}
      />
      <input
        className={rangeInputStyle}
        type="number"
        min={1}
        aria-label={t('contractStorage.column.rangeEndAria')}
        value={toText}
        onChange={e => setToText(e.target.value)}
        onBlur={commitBounds}
        onKeyDown={commitOnEnter}
      />
      <button
        type="button"
        className={rangeButtonStyle}
        disabled={length !== undefined && range.from + span >= length}
        onClick={() => commit(String(range.from + span), String(range.to + span))}
      >
        {t('contractStorage.column.next')}
      </button>
    </div>
  );
}
