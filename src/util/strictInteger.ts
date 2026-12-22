const DECIMAL_INTEGER = /^\d+$/;

export function parseStrictInteger(value: string | number | undefined): number | null {
  if (value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? value : null;
  }
  if (typeof value !== 'string' || !DECIMAL_INTEGER.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function parseDecimalBigInt(raw: string): bigint | null {
  return DECIMAL_INTEGER.test(raw) ? BigInt(raw) : null;
}

export function parseHexQuantity(value: unknown): number | null {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]+$/.test(value)) return null;
  const parsed = Number(BigInt(value));
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function parseQuantity(raw: unknown): bigint | null {
  if (typeof raw === 'bigint') return raw >= 0n ? raw : null;
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 0 ? BigInt(raw) : null;
  }
  if (typeof raw === 'string' && raw !== '') {
    try {
      const value = BigInt(raw);
      return value >= 0n ? value : null;
    } catch {
      return null;
    }
  }
  return null;
}
