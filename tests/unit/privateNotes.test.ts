import { describe, it, expect, beforeEach } from 'vitest';
import { getAddress } from 'viem';
import {
  clearPrivateNote,
  parsePrivateNoteKey,
  parseStoredPrivateNote,
  privateNoteStorageKey,
  PRIVATE_NOTE_KEY_PREFIX,
  PRIVATE_NOTE_KEY_RE,
  PRIVATE_NOTE_MAX_CHARS,
  readPrivateNote,
  type PrivateNoteStorage,
} from '@/util/privateNotes';

const BODY = '0x1234567890abcdef1234567890abcdef12345678';
const CHECKSUMMED = getAddress(BODY);
const OTHER = getAddress('0xabcdef0000000000000000000000000000000001');

function memoryStorage(): PrivateNoteStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: key => {
      map.delete(key);
    },
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe('key grammar', () => {
  it('builds the key from the checksummed form, normalizing case-tiers through', () => {
    expect(privateNoteStorageKey(1, BODY)).toBe(`${PRIVATE_NOTE_KEY_PREFIX}1:${CHECKSUMMED}`);
    expect(privateNoteStorageKey(1, BODY.toLowerCase())).toBe(
      privateNoteStorageKey(1, CHECKSUMMED),
    );
    expect(privateNoteStorageKey(137, CHECKSUMMED)).toBe(
      `${PRIVATE_NOTE_KEY_PREFIX}137:${CHECKSUMMED}`,
    );
  });

  it('returns null (no key, no write) for malformed addresses and chain ids', () => {
    for (const bad of ['hello', '0x123', `0x${'g'.repeat(40)}`, '', '  ']) {
      expect(privateNoteStorageKey(1, bad)).toBeNull();
    }
    expect(privateNoteStorageKey(1, '0x1234567890AbCdEf1234567890abCdEf12345678')).toBeNull();
    expect(privateNoteStorageKey(0, CHECKSUMMED)).toBeNull();
    expect(privateNoteStorageKey(1.5, CHECKSUMMED)).toBeNull();
  });

  it('splits scanned keys back into parts, rejecting off-grammar keys', () => {
    expect(parsePrivateNoteKey(`${PRIVATE_NOTE_KEY_PREFIX}1:${CHECKSUMMED}`)).toEqual({
      chainId: 1,
      address: CHECKSUMMED,
    });
    expect(parsePrivateNoteKey(`${PRIVATE_NOTE_KEY_PREFIX}1:${BODY.toLowerCase()}`)).toEqual({
      chainId: 1,
      address: CHECKSUMMED,
    });
    for (const foreign of [
      'be:theme',
      `be:privateNote:1:${'z'.repeat(40)}`,
      `be:privateNote:0:${CHECKSUMMED}`,
      `custom-abi:1:${BODY.toLowerCase()}`,
      `be:privateNote:1:${'0'.repeat(41)}`,
    ]) {
      expect(parsePrivateNoteKey(foreign)).toBeNull();
    }
  });
});

describe('readPrivateNote', () => {
  it('reads back only what the app itself would have written', () => {
    const storage = memoryStorage();
    expect(readPrivateNote(1, CHECKSUMMED, storage)).toBeNull();
    storage.map.set(`${PRIVATE_NOTE_KEY_PREFIX}1:${CHECKSUMMED}`, '');
    expect(readPrivateNote(1, CHECKSUMMED, storage)).toBeNull();
    storage.map.set(
      `${PRIVATE_NOTE_KEY_PREFIX}1:${CHECKSUMMED}`,
      'x'.repeat(PRIVATE_NOTE_MAX_CHARS + 1),
    );
    expect(readPrivateNote(1, CHECKSUMMED, storage)).toBeNull();
    storage.map.set(`${PRIVATE_NOTE_KEY_PREFIX}1:${CHECKSUMMED}`, 'real note');
    expect(readPrivateNote(1, CHECKSUMMED, storage)).toBe('real note');
    expect(readPrivateNote(1, BODY.toLowerCase(), storage)).toBe('real note');
  });

  it('parseStoredPrivateNote is the pure payload guard', () => {
    expect(parseStoredPrivateNote(null)).toBeNull();
    expect(parseStoredPrivateNote('')).toBeNull();
    expect(parseStoredPrivateNote('x'.repeat(PRIVATE_NOTE_MAX_CHARS))).toBe(
      'x'.repeat(PRIVATE_NOTE_MAX_CHARS),
    );
    expect(parseStoredPrivateNote('x'.repeat(PRIVATE_NOTE_MAX_CHARS + 1))).toBeNull();
  });
});

describe('clearPrivateNote', () => {
  it('removes exactly the (chainId, address) note and reports whether one existed', () => {
    localStorage.setItem(`${PRIVATE_NOTE_KEY_PREFIX}1:${CHECKSUMMED}`, 'keep me');
    localStorage.setItem(`${PRIVATE_NOTE_KEY_PREFIX}137:${CHECKSUMMED}`, 'other chain');
    expect(clearPrivateNote(1, CHECKSUMMED)).toBe(true);
    expect(localStorage.getItem(`${PRIVATE_NOTE_KEY_PREFIX}1:${CHECKSUMMED}`)).toBeNull();
    expect(readPrivateNote(137, CHECKSUMMED)).toBe('other chain');
    expect(clearPrivateNote(1, CHECKSUMMED)).toBe(false);
    expect(clearPrivateNote(1, 'zzz')).toBe(false);
  });
});

describe('key builders always match the pinned pattern', () => {
  it('every key the legacy store can build is inside the be:privateNote: grammar', () => {
    for (const [chainId, address] of [
      [1, CHECKSUMMED],
      [137, OTHER],
      [31337, BODY.toLowerCase()],
    ] as const) {
      const key = privateNoteStorageKey(chainId, address);
      expect(key).not.toBeNull();
      expect(key!).toMatch(PRIVATE_NOTE_KEY_RE);
    }
  });
});
