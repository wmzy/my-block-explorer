import { z } from 'zod';
import { isHash } from 'viem';
import { normalize } from 'viem/ens';

import { isChainSupported } from '../config/chains';
import { addressVerdict, isValidAddress } from './address';
import { parseStrictInteger } from './strictInteger';

export { parseStrictInteger };

export function isValidTransactionHash(hash: string): boolean {
  return isHash(hash);
}

export function isValidBlockNumber(blockNumber: string | number): boolean {
  const num = parseStrictInteger(blockNumber);
  return num !== null && num >= 0;
}

type PaginationParseOptions = {
  maxLimit?: number;
  defaultLimit?: number;
  limitOverCap?: 'clamp' | 'reject';
  maxOffset?: number;
  defaultOffset?: number;
  minOffset?: number;
  negativeOffset?: 'clamp' | 'reject';
  limitBelowOne?: 'clamp' | 'reject';
};

export const listPaginationSchema = z.object({
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).default(20),
});
const STRICT_UNSIGNED = z.string().regex(/^\d+$/);
const STRICT_SIGNED = z.string().regex(/^-?\d+$/);

export function parsePaginationParams(
  offsetRaw: string | undefined,
  limitRaw: string | undefined,
  options: PaginationParseOptions = {},
): { offset: number | null; limit: number | null } {
  const {
    maxLimit,
    defaultLimit = 20,
    limitOverCap = 'clamp',
    limitBelowOne,
    maxOffset,
    defaultOffset = 0,
    minOffset = 0,
    negativeOffset = 'clamp',
  } = options;

  const parseOffsetValue = (raw: string): number | null => {
    if (negativeOffset === 'clamp' && raw.startsWith('-')) {
      const numeric = Number(raw);
      return Number.isSafeInteger(numeric) ? numeric : null;
    }
    const schema = negativeOffset === 'clamp' ? STRICT_SIGNED : STRICT_UNSIGNED;
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return null;
    const value = Number(raw);
    return Number.isSafeInteger(value) ? value : null;
  };

  let offset: number | null;
  if (offsetRaw === undefined || offsetRaw === '') {
    offset = defaultOffset;
  } else {
    const parsed = parseOffsetValue(offsetRaw);
    if (parsed === null) {
      offset = null;
    } else {
      const floored = Math.max(parsed, minOffset);
      offset = maxOffset === undefined ? floored : Math.min(floored, maxOffset);
    }
  }

  let limit: number | null;
  if (limitRaw === undefined || limitRaw === '') {
    limit = defaultLimit;
  } else {
    const parsedString = STRICT_UNSIGNED.safeParse(limitRaw);
    const parsed = parsedString.success ? Number(limitRaw) : null;
    if (parsed === null || !Number.isSafeInteger(parsed)) {
      limit = null;
    } else {
      const lifted = parsed < 1 && limitBelowOne === 'clamp' ? 1 : parsed;
      if (lifted < 1) {
        limit = null;
      } else if (maxLimit === undefined) {
        limit = lifted;
      } else if (limitOverCap === 'reject') {
        limit = lifted > maxLimit ? null : lifted;
      } else {
        limit = Math.min(lifted, maxLimit);
      }
    }
  }

  return { offset, limit };
}

export function detectSearchType(input: string): 'address' | 'hash' | 'block' | 'ens' | 'unknown' {
  if (!input || typeof input !== 'string') return 'unknown';

  const trimmed = input.trim();

  if (isValidAddress(trimmed)) {
    return 'address';
  }

  if (isValidTransactionHash(trimmed)) {
    return 'hash';
  }

  if (/^\d+$/.test(trimmed) && isValidBlockNumber(trimmed)) {
    return 'block';
  }

  if (/\.eth$/i.test(trimmed)) {
    try {
      if (normalize(trimmed).endsWith('.eth')) return 'ens';
    } catch {
      // Not a valid ENS name — falls through to 'unknown'.
    }
  }

  return 'unknown';
}

export function sanitizeInput(input: string): string {
  if (!input || typeof input !== 'string') return '';

  let cleaned = input.trim();

  if (/^[a-fA-F0-9]{40}$/.test(cleaned)) {
    cleaned = `0x${cleaned}`;
  } else if (/^[a-fA-F0-9]{64}$/.test(cleaned)) {
    cleaned = `0x${cleaned}`;
  }

  return cleaned;
}

type ParsedChainAndAddressParams =
  | { chainId: number; address: `0x${string}` }
  | {
    error:
      | 'invalid_chain_id'
      | 'unsupported_chain'
      | 'invalid_address_format'
      | 'invalid_address_checksum';
    message: string;
  };

export function parseChainAndAddressParams(
  chainIdRaw: string,
  addressRaw: string,
): ParsedChainAndAddressParams {
  const chainId = parseStrictInteger(chainIdRaw);
  if (chainId === null || chainId <= 0) {
    return { error: 'invalid_chain_id', message: 'Invalid chain ID' };
  }
  if (!isChainSupported(chainId)) {
    return { error: 'unsupported_chain', message: 'Unsupported chain' };
  }

  const verdict = addressVerdict(addressRaw);
  if (verdict.tier === 'invalid-shape') {
    return { error: 'invalid_address_format', message: 'Invalid address format' };
  }
  if (verdict.tier === 'invalid-checksum') {
    return { error: 'invalid_address_checksum', message: 'Invalid address checksum' };
  }
  return { chainId, address: verdict.checksummed.toLowerCase() as `0x${string}` };
}

type ParsedHttpUrl =
  | { ok: true; url: URL }
  | { ok: false; reason: 'syntax' | 'protocol' };

export function parseHttpUrl(raw: string): ParsedHttpUrl {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'syntax' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: 'protocol' };
  }
  return { ok: true, url };
}
