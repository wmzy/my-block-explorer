import { getAddress } from 'viem';
import { checkAddressValidity, checksummedAddressOrNull } from '@/util/addressValidity';
import { readStorageItem, removeStorageItem } from '@/util/storageAccess';
import { PRIVATE_NOTE_KEY_PREFIX, PRIVATE_NOTE_KEY_RE } from '@/util/storageKeys';
import { parseStrictInteger } from '@/util/strictInteger';

export { PRIVATE_NOTE_KEY_PREFIX, PRIVATE_NOTE_KEY_RE };

export const PRIVATE_NOTE_MAX_CHARS = 280;

export type PrivateNoteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function privateNoteStorageKey(chainId: number, address: string): string | null {
  if (!Number.isInteger(chainId) || chainId <= 0) return null;
  const checksummed = checksummedAddressOrNull(address);
  if (checksummed === null) return null;
  return `${PRIVATE_NOTE_KEY_PREFIX}${chainId}:${checksummed}`;
}

export function parsePrivateNoteKey(key: string): { chainId: number; address: string } | null {
  if (!PRIVATE_NOTE_KEY_RE.test(key)) return null;
  const rest = key.slice(PRIVATE_NOTE_KEY_PREFIX.length);
  const separator = rest.indexOf(':');
  if (separator <= 0) return null;
  const chainId = parseStrictInteger(rest.slice(0, separator));
  const address = rest.slice(separator + 1);
  if (chainId === null || chainId <= 0) return null;
  if (!checkAddressValidity(address).valid) return null;
  return { chainId, address: getAddress(address) };
}

export function parseStoredPrivateNote(raw: string | null): string | null {
  if (raw === null || raw.length === 0 || raw.length > PRIVATE_NOTE_MAX_CHARS) return null;
  return raw;
}

export function readPrivateNote(
  chainId: number,
  address: string,
  storage?: PrivateNoteStorage,
): string | null {
  const key = privateNoteStorageKey(chainId, address);
  if (key === null) return null;
  return parseStoredPrivateNote(readStorageItem(key, null, storage));
}

export function clearPrivateNote(
  chainId: number,
  address: string,
  storage?: PrivateNoteStorage,
): boolean {
  const key = privateNoteStorageKey(chainId, address);
  if (key === null) return false;
  const existed = parseStoredPrivateNote(readStorageItem(key, null, storage)) !== null;
  return existed && removeStorageItem(key, storage);
}
