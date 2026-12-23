import { hexToBigInt, pad } from 'viem';
import type { Hex } from 'viem';

import { HEX_ADDRESS_RE } from './address';
import { isRecord } from './isRecord';
import { parseQuantity } from './strictInteger';

const ZERO_WORD: Hex = `0x${'0'.repeat(64)}`;
const HEX_WORD_RE = /^0x[0-9a-fA-F]{1,64}$/;
const HEX_CODE_RE = /^0x(?:[0-9a-fA-F]{2})*$/;
const BURN_ADDRESS = '0x0000000000000000000000000000000000000000';

export type StorageSlotChange = {
  slot: Hex;
  slotNumber: string;
  from: Hex;
  to: Hex;
};

export type AccountStateChange = {
  address: string;
  created: boolean;
  deleted: boolean;
  balance: { from: bigint; to: bigint } | null;
  nonce: { from: number; to: number } | null;
  code: { from: Hex | null; to: Hex | null } | null;
  storage: StorageSlotChange[];
};

export type StateDiff = {
  source: 'prestate' | 'replay';
  accounts: AccountStateChange[];
};

type AccountFields = Record<string, unknown>;
type QuantityChange = { from: bigint; to: bigint };
type NonceChange = { from: number; to: number };
type CodeChange = { from: Hex | null; to: Hex | null };
type OpChange = { from: unknown; hasFrom: boolean; to: unknown; hasTo: boolean };
type OrderedSlotChange = { order: bigint; change: StorageSlotChange };

const readAccountMap = (raw: unknown): Map<string, AccountFields> | null => {
  if (!isRecord(raw)) return null;
  const accounts = new Map<string, AccountFields>();
  for (const [key, value] of Object.entries(raw)) {
    if (!HEX_ADDRESS_RE.test(key) || !isRecord(value)) continue;
    accounts.set(key.toLowerCase(), value);
  }
  return accounts;
};

const normalizeWord = (raw: unknown): Hex | null => {
  if (typeof raw !== 'string' || !HEX_WORD_RE.test(raw)) return null;
  return pad(raw.toLowerCase() as Hex, { size: 32 });
};

// undefined = unknown or malformed, null = no code at all.
const normalizeCode = (raw: unknown): Hex | null | undefined => {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !HEX_CODE_RE.test(raw)) return undefined;
  return raw === '0x' ? null : (raw.toLowerCase() as Hex);
};

const parseNonce = (raw: unknown): number | null => {
  const quantity = parseQuantity(raw);
  if (quantity === null || quantity > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(quantity);
};

const isEmptyAccount = (fields: AccountFields): boolean =>
  fields.balance === undefined &&
  fields.nonce === undefined &&
  fields.code === undefined &&
  (!isRecord(fields.storage) || Object.keys(fields.storage).length === 0);

// A post entry proves deletion only through the explicit cleared shape (empty code,
// zero balance and nonce). A bare zero balance is ambiguous: nodes omit unchanged
// fields, so it may just be an account that spent everything.
const isClearedAccount = (fields: AccountFields): boolean =>
  normalizeCode(fields.code) === null &&
  (fields.balance === undefined || parseQuantity(fields.balance) === 0n) &&
  (fields.nonce === undefined || parseNonce(fields.nonce) === 0) &&
  (!isRecord(fields.storage) || Object.keys(fields.storage).length === 0);

const diffQuantity = (
  fromRaw: unknown,
  toRaw: unknown,
  created: boolean,
  deleted: boolean,
): QuantityChange | null => {
  const from = fromRaw === undefined ? (created ? 0n : null) : parseQuantity(fromRaw);
  const to = toRaw === undefined ? (deleted ? 0n : null) : parseQuantity(toRaw);
  if (from === null || to === null || from === to) return null;
  return { from, to };
};

const diffNonce = (
  fromRaw: unknown,
  toRaw: unknown,
  created: boolean,
  deleted: boolean,
): NonceChange | null => {
  const from = fromRaw === undefined ? (created ? 0 : null) : parseNonce(fromRaw);
  const to = toRaw === undefined ? (deleted ? 0 : null) : parseNonce(toRaw);
  if (from === null || to === null || from === to) return null;
  return { from, to };
};

const diffCode = (
  fromRaw: unknown,
  toRaw: unknown,
  created: boolean,
  deleted: boolean,
): CodeChange | null => {
  const from = fromRaw === undefined ? (created ? null : undefined) : normalizeCode(fromRaw);
  const to = toRaw === undefined ? (deleted ? null : undefined) : normalizeCode(toRaw);
  if (from === undefined || to === undefined || from === to) return null;
  return { from, to };
};

const makeSlotChange = (slot: Hex, from: Hex, to: Hex): OrderedSlotChange => ({
  order: hexToBigInt(slot),
  change: { slot, slotNumber: hexToBigInt(slot).toString(), from, to },
});

const sortBySlot = (entries: OrderedSlotChange[]): StorageSlotChange[] => {
  entries.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  return entries.map(entry => entry.change);
};

const readStorageWords = (raw: unknown): Map<Hex, Hex> => {
  const words = new Map<Hex, Hex>();
  if (!isRecord(raw)) return words;
  for (const [key, value] of Object.entries(raw)) {
    const slot = normalizeWord(key);
    const word = normalizeWord(value);
    if (slot !== null && word !== null) words.set(slot, word);
  }
  return words;
};

// Both maps list only the slots that changed; a slot missing on one side was
// zero there (tracers omit zero words), so it is read against the zero word.
const diffStorageWords = (
  fromWords: Map<Hex, Hex>,
  toWords: Map<Hex, Hex>,
): StorageSlotChange[] => {
  const entries: OrderedSlotChange[] = [];
  for (const slot of new Set([...fromWords.keys(), ...toWords.keys()])) {
    const from = fromWords.get(slot) ?? ZERO_WORD;
    const to = toWords.get(slot) ?? ZERO_WORD;
    if (from === to) continue;
    entries.push(makeSlotChange(slot, from, to));
  }
  return sortBySlot(entries);
};

const buildPrestateAccount = (
  address: string,
  pre: AccountFields | undefined,
  post: AccountFields | undefined,
  created: boolean,
  deleted: boolean,
): AccountStateChange | null => {
  const balance = diffQuantity(pre?.balance, post?.balance, created, deleted);
  const nonce = diffNonce(pre?.nonce, post?.nonce, created, deleted);
  const code = diffCode(pre?.code, post?.code, created, deleted);
  const storage = diffStorageWords(readStorageWords(pre?.storage), readStorageWords(post?.storage));
  if (balance === null && nonce === null && code === null && storage.length === 0) return null;
  return { address, created, deleted, balance, nonce, code, storage };
};

// prestateTracer with diffMode: { pre: { address: fields }, post: { address: fields } },
// each side carrying only the fields that changed (a created account has an empty pre side).
export function normalizePrestateDiff(raw: unknown): StateDiff | null {
  if (!isRecord(raw)) return null;
  const pre = readAccountMap(raw.pre ?? raw.prestate);
  const post = readAccountMap(raw.post ?? raw.poststate);
  if (pre === null || post === null) return null;
  const accounts: AccountStateChange[] = [];
  for (const address of new Set([...pre.keys(), ...post.keys()])) {
    const preFields = pre.get(address);
    const postFields = post.get(address);
    const created = preFields === undefined || isEmptyAccount(preFields);
    const deleted =
      postFields === undefined || isEmptyAccount(postFields) || isClearedAccount(postFields);
    if (created && deleted) continue;
    const account = buildPrestateAccount(address, preFields, postFields, created, deleted);
    if (account !== null) accounts.push(account);
  }
  return { source: 'prestate', accounts: burnAddressLast(accounts) };
}

const readOp = (raw: unknown): OpChange | null => {
  if (!isRecord(raw)) return null;
  if ('+' in raw) return { from: undefined, hasFrom: false, to: raw['+'], hasTo: true };
  if ('-' in raw) return { from: raw['-'], hasFrom: true, to: undefined, hasTo: false };
  const star = raw['*'];
  if (isRecord(star)) return { from: star.from, hasFrom: true, to: star.to, hasTo: true };
  return null;
};

const opAdds = (op: OpChange | null): boolean => op !== null && !op.hasFrom;
const opRemoves = (op: OpChange | null): boolean => op !== null && !op.hasTo;

const applyQuantityOp = (op: OpChange | null): QuantityChange | null => {
  if (op === null) return null;
  const from = op.hasFrom ? parseQuantity(op.from) : 0n;
  const to = op.hasTo ? parseQuantity(op.to) : 0n;
  if (from === null || to === null || from === to) return null;
  return { from, to };
};

const applyNonceOp = (op: OpChange | null): NonceChange | null => {
  if (op === null) return null;
  const from = op.hasFrom ? parseNonce(op.from) : 0;
  const to = op.hasTo ? parseNonce(op.to) : 0;
  if (from === null || to === null || from === to) return null;
  return { from, to };
};

const applyCodeOp = (op: OpChange | null): CodeChange | null => {
  if (op === null) return null;
  const from = op.hasFrom ? (normalizeCode(op.from) ?? null) : null;
  const to = op.hasTo ? (normalizeCode(op.to) ?? null) : null;
  return from === to ? null : { from, to };
};

const replayStorage = (raw: unknown): StorageSlotChange[] => {
  const entries: OrderedSlotChange[] = [];
  if (!isRecord(raw)) return [];
  for (const [key, opRaw] of Object.entries(raw)) {
    const slot = normalizeWord(key);
    const op = readOp(opRaw);
    if (slot === null || op === null) continue;
    const from = op.hasFrom ? normalizeWord(op.from) : ZERO_WORD;
    const to = op.hasTo ? normalizeWord(op.to) : ZERO_WORD;
    if (from === null || to === null || from === to) continue;
    entries.push(makeSlotChange(slot, from, to));
  }
  return sortBySlot(entries);
};

// trace_replayTransaction: { stateDiff: { address: { balance: { "*": { from, to } } } } },
// where each field carries "+", "-" or "*".
export function normalizeReplayStateDiff(raw: unknown): StateDiff | null {
  if (!isRecord(raw) || !isRecord(raw.stateDiff)) return null;
  const accounts: AccountStateChange[] = [];
  for (const [key, value] of Object.entries(raw.stateDiff)) {
    if (!HEX_ADDRESS_RE.test(key) || !isRecord(value)) continue;
    const balanceOp = readOp(value.balance);
    const nonceOp = readOp(value.nonce);
    const codeOp = readOp(value.code);
    const created = opAdds(codeOp) || (codeOp === null && opAdds(balanceOp));
    const deleted = opRemoves(codeOp) || (codeOp === null && opRemoves(balanceOp));
    const balance = applyQuantityOp(balanceOp);
    const nonce = applyNonceOp(nonceOp);
    const code = applyCodeOp(codeOp);
    const storage = replayStorage(value.storage);
    if (balance === null && nonce === null && code === null && storage.length === 0) continue;
    accounts.push({ address: key.toLowerCase(), created, deleted, balance, nonce, code, storage });
  }
  return { source: 'replay', accounts: burnAddressLast(accounts) };
}

// The zero address only ever shows up for base-fee burns; keep the actors first.
const burnAddressLast = (accounts: AccountStateChange[]): AccountStateChange[] =>
  accounts.sort((a, b) => Number(a.address === BURN_ADDRESS) - Number(b.address === BURN_ADDRESS));

export function countStorageChanges(diff: StateDiff): number {
  return diff.accounts.reduce((total, account) => total + account.storage.length, 0);
}
