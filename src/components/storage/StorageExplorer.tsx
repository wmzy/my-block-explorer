import { css } from '@linaria/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Hex } from 'viem';
import {
  StorageValuesProvider,
  useRefreshStorageValues,
  useStorageValuesPending,
  type SlotReader,
} from '@/services/storageValues';
import { EmptyState } from '@/components/ui/ErrorState';
import { t, useLocale } from '@/i18n';
import type { StorageLayout, StorageType } from '@/types/storage';
import { arrayElementPlacement, slotAdd } from '@/util/storageSlots';
import {
  DEFAULT_COLUMN_SPAN,
  decodeStoragePath,
  encodeStoragePath,
  resolveColumns,
  augmentLayoutTypes,
  type ResolvedColumn,
  type Segment,
} from './columnModel';
import { StorageColumn } from './StorageColumn';

const containerStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-4);
`;

const headerStyle = css`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
`;

const titleStyle = css`
  font-size: var(--haze-text-lg);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  margin: 0;
`;

const footnoteStyle = css`
  margin: var(--haze-space-1) 0 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
  overflow-wrap: anywhere;
`;

const controlsStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
`;

const toggleStyle = css`
  padding: var(--haze-space-1) var(--haze-space-3);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  background: transparent;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  cursor: pointer;

  &[aria-pressed='true'] {
    color: var(--haze-color-primary);
    border-color: var(--haze-color-primary);
  }

  &:hover {
    background: var(--haze-color-bg-elevated);
  }
`;

const pendingStyle = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

const refreshAllStyle = css`
  padding: var(--haze-space-1) var(--haze-space-3);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-primary);
  background: transparent;
  border: 1px solid var(--haze-color-primary);
  border-radius: var(--haze-radius-sm);
  cursor: pointer;

  &:hover {
    background: var(--haze-color-bg-elevated);
  }
`;

const columnsRowStyle = css`
  display: flex;
  gap: var(--haze-space-4);
  overflow-x: auto;
  align-items: flex-start;
  padding-bottom: var(--haze-space-2);

  @media (max-width: 768px) {
    flex-direction: column;
    overflow-x: visible;
  }
`;

type StorageExplorerProps = {
  chainId: number;
  layoutAddress: string;
  address: string;
  layout: StorageLayout;
  initialPath?: string;
  onPathChange?: (sv: string | undefined) => void;
  reader?: SlotReader;
};

export function StorageExplorer(props: StorageExplorerProps) {
  useLocale();
  const { chainId, address, layoutAddress, layout, initialPath, onPathChange, reader } = props;
  const [valuesEnabled, setValuesEnabled] = useState(true);
  const [segments, setSegments] = useState<Segment[]>(() => decodeStoragePath(initialPath) ?? []);
  const lastSyncedPathRef = useRef<string | undefined>(initialPath);

  const applySegments = (next: Segment[]) => {
    setSegments(next);
    const encoded = encodeStoragePath(next);
    lastSyncedPathRef.current = encoded;
    onPathChange?.(encoded);
  };

  useEffect(() => {
    if (initialPath === lastSyncedPathRef.current) return;
    lastSyncedPathRef.current = initialPath;
    setSegments(decodeStoragePath(initialPath) ?? []);
  }, [initialPath]);

  const identityRef = useRef(`${chainId}:${address}:${layoutAddress}`);
  useEffect(() => {
    const identity = `${chainId}:${address}:${layoutAddress}`;
    if (identityRef.current === identity) return;
    identityRef.current = identity;
    setSegments([]);
    lastSyncedPathRef.current = undefined;
    onPathChange?.(undefined);
  }, [chainId, address, layoutAddress, onPathChange]);

  const effectiveLayout = useMemo(() => augmentLayoutTypes(layout), [layout]);
  const columns = useMemo(
    () => resolveColumns(effectiveLayout, segments),
    [effectiveLayout, segments],
  );
  const typeLookup = useMemo(() => {
    const types = effectiveLayout.types;
    return (typeKey: string): StorageType | null => types?.[typeKey] ?? null;
  }, [effectiveLayout]);

  const drillFrom = (index: number, added: Segment[]) => {
    applySegments([...segments.slice(0, index), ...added]);
  };

  const closeColumn = (index: number) => {
    applySegments(segments.slice(0, Math.max(0, index - 1)));
  };

  const changeRange = (index: number, from: number, to: number) => {
    if (index < 1) return;
    const next = segments.slice();
    const own = next[index - 1];
    const governing = next[index];
    if (own?.t === 'a') {
      next[index - 1] = { t: 'a', from, to };
    } else if (governing?.t === 'a') {
      next[index] = { t: 'a', from, to };
    } else {
      next.splice(index, 0, { t: 'a', from, to });
    }
    applySegments(next);
  };

  if (layout.storage.length === 0) {
    return (
      <div>
        <h2 className={titleStyle}>{t('contractStorage.title')}</h2>
        <EmptyState message={t('contractStorage.emptyLayout')} />
      </div>
    );
  }

  return (
    <StorageValuesProvider
      chainId={chainId}
      address={address}
      enabled={valuesEnabled}
      reader={reader}
    >
      <div className={containerStyle}>
        <div className={headerStyle}>
          <div>
            <h2 className={titleStyle}>{t('contractStorage.title')}</h2>
            {layoutAddress !== address && (
              <p className={footnoteStyle}>
                {t('contractStorage.proxyFootnote', {
                  address,
                  layoutAddress,
                })}
              </p>
            )}
          </div>
          <HeaderControls
            valuesEnabled={valuesEnabled}
            onToggleValues={() => setValuesEnabled(v => !v)}
          />
        </div>
        <div className={columnsRowStyle}>
          {columns.flatMap((column, index) => {
            const createdRangeView =
              index > 0 && segments[index - 1]?.t === 'a' && column.error === undefined;
            if (createdRangeView) return [];
            return [
              <StorageColumn
                key={column.segments.length === 0 ? 'root' : encodeStoragePath(column.segments)}
                column={column}
                chainId={chainId}
                address={address}
                lengthSlot={
                  column.error === undefined &&
                  column.node.kind === 'array' &&
                  column.node.fixedLength === null
                    ? lengthSlotForColumn(columns, index)
                    : null
                }
                range={rangeForColumn(columns, segments, index)}
                onClose={() => closeColumn(index)}
                onOpenMember={label => drillFrom(index, [{ t: 'm', label }])}
                onOpenMappingKey={(label, key) =>
                  drillFrom(
                    index,
                    isMappingShell(column)
                      ? [{ t: 'k', key }]
                      : [
                          { t: 'm', label },
                          { t: 'k', key },
                        ],
                  )}
                onOpenIndex={elementIndex => drillFrom(index, [{ t: 'i', index: elementIndex }])}
                onOpenElementMappingKey={(elementIndex, key) =>
                  drillFrom(index, [
                    { t: 'i', index: elementIndex },
                    { t: 'k', key },
                  ])}
                onRangeChange={(from, to) => changeRange(index, from, to)}
                typeLookup={typeLookup}
              />,
            ];
          })}
        </div>
      </div>
    </StorageValuesProvider>
  );
}

function HeaderControls({
  valuesEnabled,
  onToggleValues,
}: {
  valuesEnabled: boolean;
  onToggleValues: () => void;
}) {
  useLocale();
  const pending = useStorageValuesPending();
  const refresh = useRefreshStorageValues();
  return (
    <div className={controlsStyle}>
      <button
        type="button"
        className={toggleStyle}
        aria-pressed={valuesEnabled}
        title={t('contractStorage.valuesToggleTitle')}
        onClick={onToggleValues}
      >
        {valuesEnabled ? t('contractStorage.valuesOn') : t('contractStorage.valuesOff')}
      </button>
      {pending > 0 && (
        <span className={pendingStyle}>
          {t('contractStorage.loadingSlots', { count: pending })}
        </span>
      )}
      <button
        type="button"
        className={refreshAllStyle}
        title={t('contractStorage.refreshAllTitle')}
        onClick={() => refresh()}
      >
        {t('contractStorage.refresh')}
      </button>
    </div>
  );
}

function isMappingShell(column: ResolvedColumn): boolean {
  return (
    column.segments.length > 0 &&
    column.node.kind === 'struct' &&
    column.node.rows.length === 1 &&
    column.node.rows[0].expand === 'mapping'
  );
}

function rangeForColumn(
  columns: ResolvedColumn[],
  segments: Segment[],
  index: number,
): { from: number; to: number } {
  const own = index >= 1 ? segments[index - 1] : undefined;
  if (own?.t === 'a') return { from: own.from, to: own.to };
  const governing = segments[index];
  if (governing?.t === 'a' && columns[index + 1]?.error === undefined) {
    return { from: governing.from, to: governing.to };
  }
  return { from: 0, to: DEFAULT_COLUMN_SPAN };
}

function lengthSlotForColumn(columns: ResolvedColumn[], index: number): Hex | null {
  let origin = index;
  while (origin > 1 && columns[origin]?.segments[origin - 1]?.t === 'a') origin -= 1;
  const opening = columns[origin]?.segments[origin - 1];
  const parent = origin >= 1 ? columns[origin - 1] : undefined;
  if (opening === undefined || parent === undefined || parent.error !== undefined) return null;

  if (opening.t === 'm' && parent.node.kind === 'struct') {
    const row = parent.node.rows.find(candidate => candidate.label === opening.label);
    return row?.slot ?? null;
  }
  if (opening.t === 'k' && parent.node.kind === 'struct') {
    const row = parent.node.rows.find(candidate => candidate.expand === 'mapping');
    return row?.slot ?? null;
  }
  if (opening.t === 'i' && parent.node.kind === 'array') {
    const elementType = parent.node.elementType;
    if (elementType === null) return null;
    const bytes = Number(elementType.numberOfBytes);
    if (!Number.isInteger(bytes) || bytes < 1) return null;
    const placement = arrayElementPlacement(opening.index, bytes);
    return slotAdd(parent.node.dataSlot, BigInt(placement.slotDelta));
  }
  return null;
}
