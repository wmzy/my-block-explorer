import { HEX_ADDRESS_RE } from './address';
import { isRecord } from './isRecord';
import { t } from '@/i18n';

export type StateOverrideEntry = {
  balance?: `0x${string}`;
  nonce?: `0x${string}`;
  code?: `0x${string}`;
  state?: Record<`0x${string}`, `0x${string}`>;
  stateDiff?: Record<`0x${string}`, `0x${string}`>;
};

export type StateOverride = Record<string, StateOverrideEntry>;

type StateOverrideParseResult =
  { ok: true; value: StateOverride } | { ok: false; details: string[] };

const HEX_QUANTITY_RE = /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/;
const HEX_BYTES_RE = /^0x(?:[0-9a-fA-F]{2})+$/;
const HEX_32_BYTE_RE = /^0x[0-9a-fA-F]{64}$/;

const MAX_ADDRESSES = 10;
const MAX_SLOTS_PER_MAP = 32;

const preview = (raw: unknown): string => {
  const text = typeof raw === 'string' ? raw : (JSON.stringify(raw) ?? String(raw));
  return text.length > 42 ? `${text.slice(0, 42)}…` : text;
};

const parseStorageMap = (
  address: string,
  field: 'state' | 'stateDiff',
  raw: unknown,
  details: string[],
): Record<`0x${string}`, `0x${string}`> | null => {
  if (!isRecord(raw)) {
    details.push(
      t('contractInteract.stateOverride.detail.mapShape', { address, field }),
    );
    return null;
  }

  const entries = Object.entries(raw);
  if (entries.length > MAX_SLOTS_PER_MAP) {
    details.push(
      t('contractInteract.stateOverride.detail.tooManySlots', {
        address,
        field,
        max: MAX_SLOTS_PER_MAP,
      }),
    );
    return null;
  }

  const map: Record<`0x${string}`, `0x${string}`> = {};
  let valid = true;
  for (const [slot, slotValue] of entries) {
    if (!HEX_32_BYTE_RE.test(slot)) {
      details.push(
        t('contractInteract.stateOverride.detail.badSlotKey', {
          address,
          field,
          preview: preview(slot),
        }),
      );
      valid = false;
      continue;
    }
    if (typeof slotValue !== 'string' || !HEX_32_BYTE_RE.test(slotValue)) {
      details.push(
        t('contractInteract.stateOverride.detail.badSlotValue', {
          address,
          field,
          slot,
        }),
      );
      valid = false;
      continue;
    }
    map[slot as `0x${string}`] = slotValue as `0x${string}`;
  }
  return valid ? map : null;
};

export function parseStateOverride(raw: unknown): StateOverrideParseResult {
  if (!isRecord(raw)) {
    return {
      ok: false,
      details: [t('contractInteract.stateOverride.detail.rootShape')],
    };
  }

  const entries = Object.entries(raw);
  if (entries.length > MAX_ADDRESSES) {
    return {
      ok: false,
      details: [
        t('contractInteract.stateOverride.detail.tooManyAddresses', { max: MAX_ADDRESSES }),
      ],
    };
  }

  const details: string[] = [];
  const value: StateOverride = {};

  for (const [address, entryRaw] of entries) {
    if (!HEX_ADDRESS_RE.test(address)) {
      details.push(
        t('contractInteract.stateOverride.detail.badAddress', { preview: preview(address) }),
      );
      continue;
    }

    if (!isRecord(entryRaw)) {
      details.push(t('contractInteract.stateOverride.detail.entryShape', { address }));
      continue;
    }

    const entry: StateOverrideEntry = {};
    const fields = Object.entries(entryRaw);

    for (const [field, fieldValue] of fields) {
      switch (field) {
        case 'balance':
        case 'nonce':
          if (typeof fieldValue !== 'string' || !HEX_QUANTITY_RE.test(fieldValue)) {
            details.push(
              t('contractInteract.stateOverride.detail.badQuantity', { address, field }),
            );
          } else {
            entry[field] = fieldValue as `0x${string}`;
          }
          break;
        case 'code':
          if (typeof fieldValue !== 'string' || !HEX_BYTES_RE.test(fieldValue)) {
            details.push(t('contractInteract.stateOverride.detail.badCode', { address }));
          } else {
            entry.code = fieldValue as `0x${string}`;
          }
          break;
        case 'state':
        case 'stateDiff': {
          const map = parseStorageMap(address, field, fieldValue, details);
          if (map) {
            entry[field] = map;
          }
          break;
        }
        default:
          details.push(
            t('contractInteract.stateOverride.detail.unknownField', { address, field }),
          );
      }
    }

    if (fields.length === 0) {
      details.push(t('contractInteract.stateOverride.detail.emptyEntry', { address }));
    } else {
      value[address] = entry;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }
  return { ok: true, value };
}
