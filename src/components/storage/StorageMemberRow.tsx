import { css } from '@linaria/core';
import { useState } from 'react';
import type { Hex } from 'viem';
import { CopyButton } from '@/components/ui/CopyButton';
import { t, useLocale } from '@/i18n';
import type { StorageMapping, StorageType } from '@/types/storage';
import { shortSlot, type StructRow } from './columnModel';
import { buildViemReadSnippet } from '@/util/storageSlotCode';
import {
  encodeMappingKey,
  formatSlotDecimal,
  mappingValueSlot,
  validateMappingKey,
} from '@/util/storageSlots';
import { StorageLeafValue } from './StorageLeafValue';

const rowStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  padding: var(--haze-space-2) var(--haze-space-3);
  border-bottom: 1px solid var(--haze-color-border);

  &:last-child {
    border-bottom: none;
  }
`;

const rowTopStyle = css`
  display: flex;
  align-items: baseline;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
  min-width: 0;
`;

const labelStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  font-weight: var(--haze-weight-medium);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 160px;
`;

const typeChipStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
  background: var(--haze-color-bg-muted);
  border-radius: var(--haze-radius-full);
  padding: 0 var(--haze-space-2);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const valueSlotStyle = css`
  flex: 1;
  min-width: 120px;
  overflow-wrap: anywhere;
`;

const openButtonStyle = css`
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

export const copyButtonStyle = css`
  padding: 0 var(--haze-space-1);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
  background: transparent;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  cursor: pointer;
  white-space: nowrap;

  &:hover {
    color: var(--haze-color-text);
    background: var(--haze-color-bg-muted);
  }
`;

const keyGroupStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  padding-left: var(--haze-space-2);
`;

const keyInputRowStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
`;

const keyInputStyle = css`
  flex: 1;
  min-width: 140px;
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

const errorTextStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-danger);
`;

const mutedTextStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
`;

function typeExpandOf(type: StorageType | null): StructRow['expand'] {
  if (type === null) return 'unknown';
  switch (type.encoding) {
    case 'mapping':
      return 'mapping';
    case 'dynamic_array':
      return 'array';
    case 'bytes':
      return 'leaf';
    case 'inplace':
      if (/\[\d+\]$/.test(type.label)) return 'array';
      if (type.label.startsWith('struct ')) {
        return 'members' in type && Array.isArray(type.members) && type.members.length > 0
          ? 'struct'
          : 'unknown';
      }
      return 'leaf';
  }
}

type StorageMemberRowProps = {
  label: string;
  slot: Hex;
  expr?: string | null;
  chainId: number;
  address: string;
  slotChip: 'decimal' | 'hex' | 'none';
  offset: number;
  type: StorageType | null;
  expand?: StructRow['expand'];
  typeLookup: (typeKey: string) => StorageType | null;
  onOpen: () => void;
  onOpenKey: (key: string) => void;
};

export function StorageMemberRow(props: StorageMemberRowProps) {
  useLocale();
  const { label, slot, slotChip, type } = props;
  const expand = props.expand ?? typeExpandOf(type);
  return (
    <div className={rowStyle}>
      <div className={rowTopStyle}>
        {slotChip === 'decimal' && (
          <CopyButton
            text={slot}
            label={t('contractStorage.column.slotDecimalLabel', {
              slot: formatSlotDecimal(slot),
            })}
            title={slot}
            className={copyButtonStyle}
          />
        )}
        {slotChip === 'hex' && (
          <CopyButton
            text={slot}
            label={t('contractStorage.column.slotLabel', { slot: shortSlot(slot) })}
            title={slot}
            className={copyButtonStyle}
          />
        )}
        {props.expr != null && (
          <CopyButton
            text={buildViemReadSnippet({
              chainId: props.chainId,
              address: props.address,
              slotExpr: props.expr,
            })}
            label="viem"
            title={t('contractStorage.member.viemTitle', {
              label,
              slot: formatSlotDecimal(slot),
            })}
            className={copyButtonStyle}
          />
        )}
        <span className={labelStyle} title={label}>
          {label}
        </span>
        <span className={typeChipStyle} title={type?.label ?? t('contractStorage.member.unknownType')}>
          {type?.label ?? t('contractStorage.member.unknownType')}
        </span>
        {expand === 'leaf' && (
          <span className={valueSlotStyle}>
            <StorageLeafValue slot={slot} offset={props.offset} type={type} />
          </span>
        )}
        {(expand === 'struct' || expand === 'array') && (
          <button type="button" className={openButtonStyle} onClick={props.onOpen}>
            {t('contractStorage.member.open')}
          </button>
        )}
      </div>
      {expand === 'mapping' && type?.encoding === 'mapping' && (
        <MappingKeyGroup
          mappingType={type}
          slot={slot}
          typeLookup={props.typeLookup}
          onOpenKey={props.onOpenKey}
        />
      )}
    </div>
  );
}

function MappingKeyGroup({
  mappingType,
  slot,
  typeLookup,
  onOpenKey,
}: {
  mappingType: StorageMapping;
  slot: Hex;
  typeLookup: (typeKey: string) => StorageType | null;
  onOpenKey: (key: string) => void;
}) {
  useLocale();
  const valueType = typeLookup(mappingType.value);
  const valueExpand = typeExpandOf(valueType);
  const keyLabel = typeLookup(mappingType.key)?.label ?? extractKeyLabel(mappingType.label);

  const [keyText, setKeyText] = useState('');
  const validationError = validateMappingKey(keyText, keyLabel);
  const hasInput = keyText !== '';
  const keyValid = hasInput && validationError === null;
  const composite =
    valueType !== null &&
    (valueExpand === 'struct' || valueExpand === 'array' || valueExpand === 'mapping');

  const encoded =
    keyValid && valueType !== null && valueExpand === 'leaf'
      ? encodeMappingKey(keyText, keyLabel)
      : null;
  const inlineSlot =
    encoded !== null && !('error' in encoded) ? mappingValueSlot(encoded.encoded, slot) : null;

  const open = () => {
    if (keyValid && composite) onOpenKey(keyText);
  };

  return (
    <div className={keyGroupStyle}>
      <div className={keyInputRowStyle}>
        <input
          className={keyInputStyle}
          type="text"
          value={keyText}
          placeholder={t('contractStorage.mapping.keyPlaceholder', { keyLabel })}
          aria-label={t('contractStorage.mapping.keyAria', { label: mappingType.label })}
          onChange={e => setKeyText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              open();
            }
          }}
        />
        {composite && (
          <button type="button" className={openButtonStyle} disabled={!keyValid} onClick={open}>
            {t('contractStorage.member.open')}
          </button>
        )}
      </div>
      {hasInput && validationError !== null && (
        <span className={errorTextStyle} role="alert">
          {validationError}
        </span>
      )}
      {keyValid && valueType === null && (
        <span className={mutedTextStyle}>{t('contractStorage.member.unknownValueType')}</span>
      )}
      {inlineSlot !== null && valueType !== null && (
        <StorageLeafValue slot={inlineSlot} offset={0} type={valueType} />
      )}
    </div>
  );
}

function extractKeyLabel(label: string): string {
  const match = /^mapping\(([^=]+)=>/.exec(label);
  return match === null ? label : match[1].trim();
}
