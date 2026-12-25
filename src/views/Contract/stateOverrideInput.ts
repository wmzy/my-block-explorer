import { errorMessage } from '@/util/errorHandler';
import { t } from '@/i18n';
import { parseStateOverride, type StateOverride } from '@/util/stateOverride';
import type {
  Address,
  Hex,
  StateOverride as ViemStateOverride,
  StateMapping as ViemStateMapping,
} from 'viem';

type StateOverrideInputResult =
  | { ok: true; value: StateOverride | undefined; warnings: string[] }
  | { ok: false; errors: string[] };

export function parseStateOverrideInput(text: string): StateOverrideInputResult {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: true, value: undefined, warnings: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    const reason = errorMessage(error);
    return {
      ok: false,
      errors: [t('contractInteract.stateOverride.invalidJson', { reason })],
    };
  }

  const result = parseStateOverride(parsed);
  if (!result.ok) {
    return { ok: false, errors: result.details };
  }

  const errors: string[] = [];
  for (const [address, entry] of Object.entries(result.value)) {
    if (entry.state !== undefined && entry.stateDiff !== undefined) {
      errors.push(t('contractInteract.stateOverride.combineConflict', { address }));
    }
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  if (Object.keys(result.value).length === 0) {
    return {
      ok: true,
      value: undefined,
      warnings: [t('contractInteract.stateOverride.empty')],
    };
  }

  return { ok: true, value: result.value, warnings: [] };
}

type ViemStateOverrideElement = {
  address: Address;
  balance?: bigint;
  nonce?: number;
  code?: Hex;
  state?: ViemStateMapping;
  stateDiff?: ViemStateMapping;
};

const toStateMapping = (map: Record<`0x${string}`, `0x${string}`>): ViemStateMapping =>
  Object.entries(map).map(([slot, value]) => ({ slot: slot as Hex, value }));

export function toViemStateOverride(value: StateOverride): ViemStateOverride {
  const entries: ViemStateOverrideElement[] = Object.entries(value).map(([address, entry]) => ({
    address: address as Address,
    ...(entry.balance !== undefined ? { balance: BigInt(entry.balance) } : {}),
    ...(entry.nonce !== undefined ? { nonce: Number(BigInt(entry.nonce)) } : {}),
    ...(entry.code !== undefined ? { code: entry.code } : {}),
    ...(entry.state !== undefined ? { state: toStateMapping(entry.state) } : {}),
    ...(entry.stateDiff !== undefined ? { stateDiff: toStateMapping(entry.stateDiff) } : {}),
  }));
  return entries as ViemStateOverride;
}
