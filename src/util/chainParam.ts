import { parseStrictInteger } from './strictInteger';

export function parseChainIdParam(raw: string | undefined): number | null {
  const parsed = parseStrictInteger(raw);
  return parsed !== null && parsed > 0 ? parsed : null;
}

export function parseBlockNumberParam(raw: string | undefined): number | null {
  const parsed = parseStrictInteger(raw);
  return parsed !== null && parsed >= 0 ? parsed : null;
}

export function resolveMainnetDefaultChainId(raw: string | undefined): number {
  return (raw === undefined ? 1 : parseChainIdParam(raw)) ?? 0;
}
