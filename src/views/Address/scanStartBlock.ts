import { parseStrictInteger } from '@/util/validation';

type ScanStartBlock =
  | { ok: true; value: 'earliest' }
  | { ok: true; value: number }
  | { ok: false };

export function parseScanStartBlock(raw: string): ScanStartBlock {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: 'earliest' };
  const parsed = parseStrictInteger(trimmed);
  if (parsed === null || parsed < 0) return { ok: false };
  return { ok: true, value: parsed };
}
