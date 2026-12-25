// Pure input parsing and formatting for the Dev node console. Nothing here touches React or
// the chain: a form validates its fields with these helpers first, then calls the devNode
// service exactly once.
import { formatUnits, parseUnits } from 'viem';
import { getChainSymbol, getNativeDecimals } from '@/config/chains';
import { addressVerdict } from '@/util/address';
import { t } from '@/i18n';

export type Hex = `0x${string}`;

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

const INTEGER_PATTERN = /^\d+$/;
const HASH_PATTERN = /^0x[0-9a-fA-F]{64}$/;
const HEX_PATTERN = /^0x[0-9a-fA-F]*$/;
const RPC_URL_PROTOCOLS = ['http:', 'https:', 'ws:', 'wss:'];

export function parseAddressInput(raw: string): Parsed<Hex> {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: false, reason: t('dev.form.enterAddress') };
  const verdict = addressVerdict(trimmed);
  if (verdict.tier === 'invalid-shape') {
    return { ok: false, reason: t('dev.form.notAddress') };
  }
  if (verdict.tier === 'invalid-checksum') {
    return {
      ok: false,
      reason: t('dev.form.badChecksum', { checksummed: verdict.checksummed }),
    };
  }
  return { ok: true, value: verdict.checksummed };
}

export function parseHashInput(raw: string): Parsed<Hex> {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: false, reason: t('dev.form.enterHash') };
  if (!HASH_PATTERN.test(trimmed)) {
    return {
      ok: false,
      reason: t('dev.form.notHash'),
    };
  }
  return { ok: true, value: trimmed.toLowerCase() as Hex };
}

export function parseIntegerInput(
  raw: string,
  label: string,
  min: number,
  max?: number,
): Parsed<number> {
  const trimmed = raw.trim();
  if (!INTEGER_PATTERN.test(trimmed)) {
    return { ok: false, reason: t('dev.form.integerWhole', { label }) };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, reason: t('dev.form.integerTooLarge', { label }) };
  }
  if (value < min) return { ok: false, reason: t('dev.form.integerMin', { label, min }) };
  if (max !== undefined && value > max) {
    return { ok: false, reason: t('dev.form.integerMax', { label, max }) };
  }
  return { ok: true, value };
}

export function parseWeiAmount(raw: string, label: string): Parsed<bigint> {
  const trimmed = raw.trim();
  if (!INTEGER_PATTERN.test(trimmed)) {
    return { ok: false, reason: t('dev.form.weiWhole', { label }) };
  }
  return { ok: true, value: BigInt(trimmed) };
}

export function parseNativeAmount(raw: string, chainId: number): Parsed<bigint> {
  const trimmed = raw.trim();
  const decimals = getNativeDecimals(chainId);
  if (trimmed === '') {
    return { ok: false, reason: t('dev.form.enterAmount', { symbol: getChainSymbol(chainId) }) };
  }
  try {
    const wei = parseUnits(trimmed, decimals);
    if (wei < 0n) return { ok: false, reason: t('dev.form.negative') };
    return { ok: true, value: wei };
  } catch {
    return {
      ok: false,
      reason: t('dev.form.invalidAmount', { decimals }),
    };
  }
}

export function parseHexInput(raw: string, label: string, bytes: number | null): Parsed<Hex> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, reason: t('dev.form.enterHex', { label: label.toLowerCase() }) };
  }
  if (!HEX_PATTERN.test(trimmed)) {
    return { ok: false, reason: t('dev.form.hexPrefix', { label }) };
  }
  if (trimmed.length % 2 !== 0) {
    return { ok: false, reason: t('dev.form.hexEven', { label }) };
  }
  if (bytes !== null && trimmed.length !== 2 + bytes * 2) {
    return {
      ok: false,
      reason: t('dev.form.hexBytes', { label, bytes, digits: bytes * 2 }),
    };
  }
  return { ok: true, value: trimmed.toLowerCase() as Hex };
}

// Storage slot / value: any 0x hex up to one word (left-padded to 32 bytes), like the service.
export function parseStorageWord(raw: string, label: string): Parsed<Hex> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, reason: t('dev.form.enterStorage', { label: label.toLowerCase() }) };
  }
  if (!HEX_PATTERN.test(trimmed)) {
    return { ok: false, reason: t('dev.form.hexPrefix', { label }) };
  }
  const digits = trimmed.slice(2);
  if (digits.length > 64) {
    return { ok: false, reason: t('dev.form.hexMaxWord', { label }) };
  }
  return { ok: true, value: `0x${digits.padStart(64, '0').toLowerCase()}` };
}

export function parseRpcUrlInput(raw: string): Parsed<string> {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: '' };
  try {
    const url = new URL(trimmed);
    if (!RPC_URL_PROTOCOLS.includes(url.protocol)) {
      return { ok: false, reason: t('dev.form.rpcProtocols') };
    }
    return { ok: true, value: trimmed };
  } catch {
    return { ok: false, reason: t('dev.form.invalidUrl') };
  }
}

// A replacement has to out-bid the transaction it replaces: +20 %, never less than 1 wei.
export function bumpFee(fee: bigint): bigint {
  const bump = fee / 5n;
  return fee + (bump < 1n ? 1n : bump);
}

export function formatNativeBalance(wei: bigint, chainId: number): string {
  const text = formatUnits(wei, getNativeDecimals(chainId));
  const trimmed = text.includes('.') ? text.replace(/\.?0+$/, '') : text;
  return `${trimmed} ${getChainSymbol(chainId)}`;
}
