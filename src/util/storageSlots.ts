import {
  concat,
  decodeAbiParameters,
  getAddress,
  hexToBigInt,
  hexToNumber,
  keccak256,
  pad,
  slice,
  toHex,
} from 'viem';
import type { Hex } from 'viem';
import { t } from '@/i18n';
import { HEX_ADDRESS_RE } from './address';

type KeyFamily = 'uint' | 'int' | 'bool' | 'address' | 'bytes' | 'string' | 'unsupported';

export function parseSlotNumber(slot: string | number | bigint): bigint {
  if (typeof slot === 'bigint') return slot;
  if (typeof slot === 'number') return BigInt(Math.trunc(slot));
  const s = slot.trim();
  if (s.startsWith('0x') || s.startsWith('0X')) return BigInt(s);
  if (s.length === 64 && /^[0-9a-fA-F]+$/.test(s)) return BigInt(`0x${s}`);
  if (/^\d+$/.test(s)) return BigInt(s);
  throw new RangeError(`unrecognized slot: ${slot}`);
}

export function normalizeSlot(slot: string | number | bigint): Hex {
  return toHex(parseSlotNumber(slot));
}

export function slotAdd(base: Hex, delta: bigint): Hex {
  const next = hexToBigInt(base) + delta;
  if (next < 0n) {
    throw new RangeError(`slot underflow: ${base} + (${delta})`);
  }
  return toHex(next);
}

export function keyTypeFamily(keyTypeLabel: string): KeyFamily {
  const label = keyTypeLabel.trim();
  if (label.startsWith('uint')) return 'uint';
  if (label.startsWith('int')) return 'int';
  if (label.startsWith('enum')) return 'uint';
  if (label === 'bool') return 'bool';
  if (label === 'address' || label.startsWith('contract ')) return 'address';
  if (label === 'string') return 'string';
  if (label === 'bytes' || /^bytes\d+$/.test(label)) return 'bytes';
  return 'unsupported';
}

export function validateMappingKey(key: string, keyTypeLabel: string): string | null {
  const trimmed = key.trim();
  if (trimmed === '') return t('contractStorage.mapping.error.empty');
  switch (keyTypeFamily(keyTypeLabel)) {
    case 'uint':
    case 'int': {
      let value: bigint;
      try {
        value = BigInt(trimmed);
      } catch {
        return t('contractStorage.mapping.error.notNumber');
      }
      if (value < 0n && keyTypeFamily(keyTypeLabel) === 'uint') {
        return t('contractStorage.mapping.error.negativeUnsigned');
      }
      return null;
    }
    case 'bool':
      return trimmed.toLowerCase() === 'true' || trimmed.toLowerCase() === 'false'
        ? null
        : t('contractStorage.mapping.error.expectedBool');
    case 'address':
      return HEX_ADDRESS_RE.test(trimmed) ? null : t('contractStorage.mapping.error.invalidAddress');
    case 'bytes': {
      if (!/^0x[0-9a-fA-F]*$/.test(trimmed) || trimmed.length % 2 !== 0) {
        return t('contractStorage.mapping.error.invalidHex');
      }
      const label = keyTypeLabel.trim();
      const fixed = /^bytes(\d+)$/.exec(label);
      if (fixed !== null && (trimmed.length - 2) / 2 !== Number(fixed[1])) {
        return t('contractStorage.mapping.error.expectedBytes', { count: fixed[1] });
      }
      return null;
    }
    case 'string':
      return null;
    default:
      return t('contractStorage.mapping.error.unsupportedType', { type: keyTypeLabel });
  }
}

export function encodeMappingKey(
  key: string,
  keyTypeLabel: string,
): { encoded: Hex } | { error: string } {
  const invalid = validateMappingKey(key, keyTypeLabel);
  if (invalid !== null) return { error: invalid };
  const trimmed = key.trim();
  const label = keyTypeLabel.trim();
  switch (keyTypeFamily(label)) {
    case 'uint':
      return { encoded: pad(toHex(BigInt(trimmed)), { size: 32 }) };
    case 'int':
      return { encoded: pad(toHex(BigInt.asUintN(256, BigInt(trimmed))), { size: 32 }) };
    case 'bool':
      return { encoded: pad(toHex(trimmed.toLowerCase() === 'true'), { size: 32 }) };
    case 'address':
      return { encoded: pad(trimmed.toLowerCase() as Hex, { size: 32 }) };
    case 'string':
      return { encoded: keccak256(toHex(key)) };
    case 'bytes': {
      const normalized = trimmed.toLowerCase() as Hex;
      if (label === 'bytes') return { encoded: keccak256(normalized) };
      return { encoded: pad(normalized, { size: 32, dir: 'right' }) };
    }
    default:
      return { error: `Unsupported key type: ${keyTypeLabel}` };
  }
}

export function mappingValueSlot(encodedKey: Hex, baseSlot: Hex): Hex {
  return keccak256(concat([encodedKey, pad(baseSlot, { size: 32 })]));
}

export function dynamicArrayDataSlot(baseSlot: Hex): Hex {
  return keccak256(pad(baseSlot, { size: 32 }));
}

export function arrayElementPlacement(
  index: number,
  baseNumberOfBytes: number,
): { slotDelta: number; offset: number } {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`invalid array index: ${index}`);
  }
  if (!Number.isInteger(baseNumberOfBytes) || baseNumberOfBytes < 1) {
    throw new RangeError(`invalid element byte size: ${baseNumberOfBytes}`);
  }
  const nPerSlot = Math.floor(32 / baseNumberOfBytes);
  if (nPerSlot < 2) {
    return { slotDelta: index * Math.ceil(baseNumberOfBytes / 32), offset: 0 };
  }
  return {
    slotDelta: Math.floor(index / nPerSlot),
    offset: (index % nPerSlot) * baseNumberOfBytes,
  };
}

export type BytesWordLayout =
  | { kind: 'short'; length: bigint; lengthOdd: boolean }
  | { kind: 'long'; length: bigint; dataSlots: number; dataSlot: Hex };

export function decodeBytesWord(word: Hex, baseSlot: Hex): BytesWordLayout {
  const full = pad(word, { size: 32 });
  const lastByte = hexToNumber(slice(full, 31));
  if (lastByte % 2 === 1) {
    const length = hexToBigInt(full) / 2n;
    const dataSlots = Number((length + 31n) / 32n);
    return { kind: 'long', length, dataSlots, dataSlot: keccak256(pad(baseSlot, { size: 32 })) };
  }
  return { kind: 'short', length: BigInt(lastByte / 2), lengthOdd: false };
}

export function abiTypeForLabel(label: string): string {
  const trimmed = label.trim();
  if (trimmed.startsWith('contract ')) return 'address';
  if (trimmed.startsWith('enum ')) return 'uint8';
  return trimmed;
}

export function formatSlotDecimal(slot: Hex): string {
  return hexToBigInt(slot).toString();
}

export function labelToBytes(label: string): number {
  if (label === 'address' || label.startsWith('contract ')) return 20;
  if (label === 'bool') return 1;
  if (label.startsWith('enum ')) return 1;
  const width = /^(?:u?int|bytes)(\d+)$/.exec(label.trim());
  if (width === null) throw new Error(`unsupported value label: ${label}`);
  const size = Number(width[1]);
  if (label.trim().startsWith('bytes')) return size;
  return Math.max(1, Math.ceil(size / 8));
}

export function decodeInplaceWordValue(word: Hex, offset: number, label: string): unknown {
  const bytes = labelToBytes(label);
  if (offset < 0 || offset + bytes > 32) {
    throw new Error(`value crosses the slot boundary: ${label} at offset ${offset}`);
  }
  const word32 = pad(word, { size: 32 });
  const piece = slice(word32, 32 - (offset + bytes), 32 - offset);
  const [decoded] = decodeAbiParameters(
    [{ type: abiTypeForLabel(label) }],
    pad(piece, { size: 32 }),
  );
  return decoded;
}

export function formatDecodedWordValue(decoded: unknown, label: string): string {
  if (typeof decoded === 'bigint') return decoded.toString();
  if (typeof decoded === 'boolean') return String(decoded);
  if (typeof decoded === 'string') {
    if (label === 'address' || label.startsWith('contract ')) {
      try {
        return getAddress(decoded);
      } catch {
        return decoded;
      }
    }
    return decoded;
  }
  return String(decoded);
}

// Display text for one packed (inplace) member of a storage word; null when the
// label is not an elementary value type (mapping, array, struct...).
export function formatInplaceWordValue(word: Hex, offset: number, label: string): string | null {
  try {
    return formatDecodedWordValue(decodeInplaceWordValue(word, offset, label), label);
  } catch {
    return null;
  }
}
