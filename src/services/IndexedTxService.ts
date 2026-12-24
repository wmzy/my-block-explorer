import type { IndexedTxSource } from '../config/indexedSources';
import type { DiscoveredTransaction } from './AddressService';
import { isRecord } from '../util/isRecord';
import { fetchWithTimeout } from '../util/fetchWithTimeout';

const TIMEOUT_MS = 10_000;
const MAX_REASON_CHARS = 200;

const HEX_TX_HASH = /^0x[0-9a-fA-F]{64}$/;
const SELECTOR = /^0x[0-9a-fA-F]{8}/;
const NO_TRANSACTIONS = /no transactions found/i;

function parseRow(row: Record<string, unknown>): DiscoveredTransaction | null {
  const hash = row.hash;
  const blockNumber = row.blockNumber;
  const timestamp = row.timeStamp;
  const from = row.from;
  const to = row.to;
  const value = row.value;
  if (typeof hash !== 'string' || !HEX_TX_HASH.test(hash)) return null;
  const block = typeof blockNumber === 'string' ? Number(blockNumber) : Number.NaN;
  const seconds = typeof timestamp === 'string' ? Number(timestamp) : Number.NaN;
  if (!Number.isSafeInteger(block) || block < 0) return null;
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  if (typeof from !== 'string' || typeof to !== 'string') return null;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const input = typeof row.input === 'string' ? row.input : '0x';
  return {
    hash,
    blockNumber: BigInt(block),
    fromAddress: from,
    toAddress: to,
    value,
    timestamp: new Date(seconds * 1000).toISOString(),
    selector: SELECTOR.test(input) ? input.slice(0, 10).toLowerCase() : null,
  };
}

export type TxListClassification =
  | { kind: 'rows'; rows: unknown[] }
  | { kind: 'empty' }
  | { kind: 'error'; message: string };

// Etherscan-compatible `module=account&action=txlist` envelope:
//   status "1" + result array                                  → a page of rows;
//   status "0" + "No transactions found" / empty result array   → an honest empty answer;
//   anything else (NOTOK, rate-limit prose, non-object body)    → error.
// An honest empty is data — the address really has no history — so callers must not
// treat it as a failure and fall back to the RPC heuristic.
export function classifyTxListResponse(body: unknown): TxListClassification {
  if (!isRecord(body)) {
    return { kind: 'error', message: 'Response was not a JSON object' };
  }
  const { status, result } = body;
  if (status === '1' && Array.isArray(result)) {
    return { kind: 'rows', rows: result };
  }
  if (
    status === '0' &&
    ((typeof body.message === 'string' && NO_TRANSACTIONS.test(body.message)) ||
      (typeof result === 'string' && NO_TRANSACTIONS.test(result)) ||
      (Array.isArray(result) && result.length === 0))
  ) {
    return { kind: 'empty' };
  }

  const detail = [body.message, result]
    .filter((part): part is string => typeof part === 'string')
    .map(part => part.trim())
    .filter(part => part !== '')
    .join(' — ');
  const shownStatus = typeof status === 'string' ? status : (JSON.stringify(status) ?? 'missing');
  return {
    kind: 'error',
    message: `Provider answered status "${shownStatus}" without a transaction page${
      detail ? `: ${detail}` : ''
    }`.slice(0, MAX_REASON_CHARS),
  };
}

export async function fetchIndexedTransactions(
  source: IndexedTxSource,
  address: string,
  limit: number,
): Promise<{ transactions: DiscoveredTransaction[]; total: number } | null> {
  const url = new URL(source.baseUrl);
  url.searchParams.set('module', 'account');
  url.searchParams.set('action', 'txlist');
  url.searchParams.set('address', address);
  url.searchParams.set('page', '1');
  url.searchParams.set('offset', String(Math.max(1, Math.min(limit, 200))));
  url.searchParams.set('sort', 'desc');

  let body: unknown;
  try {
    const response = await fetchWithTimeout(
      url.toString(),
      { headers: { accept: 'application/json' } },
      TIMEOUT_MS,
    );
    if (!response.ok) return null;
    body = await response.json();
  } catch {
    return null;
  }

  const classified = classifyTxListResponse(body);
  if (classified.kind === 'empty') return { transactions: [], total: 0 };
  if (classified.kind === 'error') return null;

  const transactions: DiscoveredTransaction[] = [];
  for (const row of classified.rows) {
    if (!isRecord(row)) continue;
    const parsed = parseRow(row);
    if (parsed !== null) transactions.push(parsed);
  }
  if (classified.rows.length > 0 && transactions.length === 0) return null;
  return { transactions, total: transactions.length };
}
