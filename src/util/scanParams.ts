import { z } from 'zod';

import { parseStrictInteger } from './strictInteger';
import { MAX_WINDOW_BLOCKS } from './scanLadder';

export const refreshSchema = z.literal('1').optional().catch(undefined);

type StrictIntRead =
  | { kind: 'absent' }
  | { kind: 'value'; value: number }
  | { kind: 'invalid' };

export function readStrictInt(raw: string | undefined): StrictIntRead {
  if (raw === undefined || raw === '') return { kind: 'absent' };
  const parsed = parseStrictInteger(raw);
  return parsed === null ? { kind: 'invalid' } : { kind: 'value', value: parsed };
}

export function windowParam(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const parsed = parseStrictInteger(raw);
  if (parsed === null || parsed < 1 || parsed > MAX_WINDOW_BLOCKS) return undefined;
  return parsed;
}
