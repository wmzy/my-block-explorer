import { type Address } from 'viem';
import { isRecord } from './isRecord';

export const MULTICALL3_ADDRESS: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';

const successResult = (outcome: unknown): { ok: true; result: unknown } | { ok: false } => {
  if (!isRecord(outcome) || outcome.status !== 'success' || !('result' in outcome)) {
    return { ok: false };
  }
  return { ok: true, result: outcome.result };
};

export function readMulticallValue(outcome: unknown): string | number | null {
  const unwrapped = successResult(outcome);
  if (!unwrapped.ok) return null;
  const { result } = unwrapped;
  return typeof result === 'string' || typeof result === 'number' ? result : null;
}

export function readMulticallBigint(outcome: unknown): bigint | null {
  const unwrapped = successResult(outcome);
  if (!unwrapped.ok) return null;
  const { result } = unwrapped;
  return typeof result === 'bigint' ? result : null;
}

export function readMulticallResult(outcome: unknown): unknown {
  const unwrapped = successResult(outcome);
  return unwrapped.ok ? unwrapped.result : null;
}
