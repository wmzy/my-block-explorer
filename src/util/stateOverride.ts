import { HEX_ADDRESS_RE } from './address';
import { isRecord } from './isRecord';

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
      `${address}.${field}: must be an object mapping 32-byte slot hex to 32-byte value hex`,
    );
    return null;
  }

  const entries = Object.entries(raw);
  if (entries.length > MAX_SLOTS_PER_MAP) {
    details.push(`${address}.${field}: too many slots (max ${MAX_SLOTS_PER_MAP})`);
    return null;
  }

  const map: Record<`0x${string}`, `0x${string}`> = {};
  let valid = true;
  for (const [slot, slotValue] of entries) {
    if (!HEX_32_BYTE_RE.test(slot)) {
      details.push(`${address}.${field}: slot key ${preview(slot)} is not a 32-byte hex value`);
      valid = false;
      continue;
    }
    if (typeof slotValue !== 'string' || !HEX_32_BYTE_RE.test(slotValue)) {
      details.push(`${address}.${field}[${slot}]: value must be a 32-byte hex value`);
      valid = false;
      continue;
    }
    map[slot as `0x${string}`] = slotValue as `0x${string}`;
  }
  return valid ? map : null;
};

export function parseStateOverride(raw: unknown): StateOverrideParseResult {
  if (!isRecord(raw)) {
    return { ok: false, details: ['stateOverride: must be an object keyed by address'] };
  }

  const entries = Object.entries(raw);
  if (entries.length > MAX_ADDRESSES) {
    return { ok: false, details: [`stateOverride: too many addresses (max ${MAX_ADDRESSES})`] };
  }

  const details: string[] = [];
  const value: StateOverride = {};

  for (const [address, entryRaw] of entries) {
    if (!HEX_ADDRESS_RE.test(address)) {
      details.push(`stateOverride: address key ${preview(address)} is not a valid hex address`);
      continue;
    }

    if (!isRecord(entryRaw)) {
      details.push(`${address}: must be an object`);
      continue;
    }

    const entry: StateOverrideEntry = {};
    const fields = Object.entries(entryRaw);

    for (const [field, fieldValue] of fields) {
      switch (field) {
        case 'balance':
        case 'nonce':
          if (typeof fieldValue !== 'string' || !HEX_QUANTITY_RE.test(fieldValue)) {
            details.push(`${address}.${field}: must be a hex quantity like 0x1 (no leading zeros)`);
          } else {
            entry[field] = fieldValue as `0x${string}`;
          }
          break;
        case 'code':
          if (typeof fieldValue !== 'string' || !HEX_BYTES_RE.test(fieldValue)) {
            details.push(`${address}.code: must be even-length hex bytecode of at least one byte`);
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
            `${address}.${field}: unknown field (expected balance, nonce, code, state, or stateDiff)`,
          );
      }
    }

    if (fields.length === 0) {
      details.push(`${address}: at least one override field is required`);
    } else {
      value[address] = entry;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }
  return { ok: true, value };
}
