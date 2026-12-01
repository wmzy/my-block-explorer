// LEGACY browser-private notes, read/clear ONLY.
//
// Notes merged into the backend address annotation (`address_labels.note`)
// — see routes/labels.ts. New writes never land in localStorage. This
// module survives for exactly two jobs: (1) the Address page offers an
// explicit "move browser-only note" action for users upgrading from an
// older build; (2) the backup format still parses old v1/v2 files' note
// rows and restores them as label rows. The key grammar remains the
// pinned `be:privateNote:<chainId>:<checksummed address>` form, and every
// key rebuild goes through the same two-tier address validity so a
// hostile file cannot reach another storage key.
//
// Key grammar (single source of truth for the writer, the reader AND the
// backup layer): `be:privateNote:<chainId>:<checksummed address>`. The
// grammar constants come from the manifest (util/storageKeys.ts) — the
// regex is what the exporter scans for and what the restore's write plan
// is pinned to, so a hostile backup file cannot reach any other
// localStorage key through private notes.
import { getAddress } from 'viem';
import { checkAddressValidity, checksummedAddressOrNull } from '@/util/addressValidity';
import { readStorageItem, removeStorageItem } from '@/util/storageAccess';
import { PRIVATE_NOTE_KEY_PREFIX, PRIVATE_NOTE_KEY_RE } from '@/util/storageKeys';
import { parseStrictInteger } from '@/util/strictInteger';

// Canonical literals live in the manifest (util/storageKeys.ts);
// re-exported so existing consumers keep this import point.
export { PRIVATE_NOTE_KEY_PREFIX, PRIVATE_NOTE_KEY_RE };

/** Hard cap enforced on save (the editor mirrors it with a live counter). */
export const PRIVATE_NOTE_MAX_CHARS = 280;

// Written keys are always checksummed, but the manifest's grammar regex
// must also match what a hand-edited storage can hold (any hex case) so
// the backup scan sees the entry and the restore normalizes it.

/** The three localStorage calls this store needs (injectable for tests). */
export type PrivateNoteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * The storage key for one (chainId, address), or null when either part is
 * unusable (malformed address / non-positive chain id). Every caller that
 * gets null MUST treat it as "no read, no write" — that is the
 * malformed-input-performs-no-write rule.
 */
export function privateNoteStorageKey(chainId: number, address: string): string | null {
  if (!Number.isInteger(chainId) || chainId <= 0) return null;
  const checksummed = checksummedAddressOrNull(address);
  if (checksummed === null) return null;
  return `${PRIVATE_NOTE_KEY_PREFIX}${chainId}:${checksummed}`;
}

/** Split a scanned storage key back into its parts; null when off-grammar. */
export function parsePrivateNoteKey(key: string): { chainId: number; address: string } | null {
  if (!PRIVATE_NOTE_KEY_RE.test(key)) return null;
  const rest = key.slice(PRIVATE_NOTE_KEY_PREFIX.length);
  const separator = rest.indexOf(':');
  if (separator <= 0) return null;
  const chainId = parseStrictInteger(rest.slice(0, separator));
  const address = rest.slice(separator + 1);
  if (chainId === null || chainId <= 0) return null;
  // The regex shape-checked the address; the two-tier check additionally
  // rejects a wrong-checksum spelling, and getAddress canonicalizes.
  if (!checkAddressValidity(address).valid) return null;
  return { chainId, address: getAddress(address) };
}

/**
 * Stored-payload guard (pure): a note the app itself would have written
 * is a non-empty string within the cap. Absent, blank, or oversized
 * (hand-corrupted) reads as null — degrade, never crash the page.
 */
export function parseStoredPrivateNote(raw: string | null): string | null {
  if (raw === null || raw.length === 0 || raw.length > PRIVATE_NOTE_MAX_CHARS) return null;
  return raw;
}

/** The saved note, or null when absent/malformed-address/storage-off. */
export function readPrivateNote(
  chainId: number,
  address: string,
  storage?: PrivateNoteStorage,
): string | null {
  const key = privateNoteStorageKey(chainId, address);
  if (key === null) return null;
  // The guarded helper resolves the injected storage or the real global
  // (whose property access can itself throw) inside its own try.
  return parseStoredPrivateNote(readStorageItem(key, null, storage));
}

/** Remove the note. Returns false when nothing was stored (or no write ran). */
export function clearPrivateNote(
  chainId: number,
  address: string,
  storage?: PrivateNoteStorage,
): boolean {
  const key = privateNoteStorageKey(chainId, address);
  if (key === null) return false;
  const existed = parseStoredPrivateNote(readStorageItem(key, null, storage)) !== null;
  // True only when a note was stored AND the removal ran — a storage
  // that throws must not report a clear that never happened.
  return existed && removeStorageItem(key, storage);
}
