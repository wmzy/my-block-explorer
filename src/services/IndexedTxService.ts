// Etherscan-compatible `txlist` client for the opt-in indexed source.
//
// Contract: `GET <base>?module=account&action=txlist&address=…&page=1&
// offset=<limit>&sort=desc` → `{status:'1', result:[{hash, blockNumber,
// timeStamp, from, to, value, input, …}]}`. Anything else (HTTP failure,
// `status:'0'`, non-array, unparseable row) resolves null and the caller
// falls back to the RPC heuristic — an indexed source may only ever ADD
// provenance, never become a new failure mode.
import type { IndexedTxSource } from '../config/indexedSources';
import type { DiscoveredTransaction } from './AddressService';
import { isRecord } from '../utils/isRecord';
import { fetchWithTimeout } from '../utils/fetchWithTimeout';

const TIMEOUT_MS = 10_000;

const HEX_TX_HASH = /^0x[0-9a-fA-F]{64}$/;
const SELECTOR = /^0x[0-9a-fA-F]{8}/;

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
    // Creation transactions have no `to`; the project convention is ''.
    toAddress: to,
    value,
    timestamp: new Date(seconds * 1000).toISOString(),
    selector: SELECTOR.test(input) ? input.slice(0, 10).toLowerCase() : null,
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

  try {
    const response = await fetchWithTimeout(
      url.toString(),
      { headers: { accept: 'application/json' } },
      TIMEOUT_MS,
    );
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (!isRecord(body) || body.status !== '1' || !Array.isArray(body.result)) return null;

    const transactions: DiscoveredTransaction[] = [];
    for (const row of body.result) {
      if (!isRecord(row)) continue;
      const parsed = parseRow(row);
      if (parsed !== null) transactions.push(parsed);
    }
    // A non-empty answer where NOTHING parses is a contract mismatch, not
    // data — let the caller fall back rather than serve a fabricated empty.
    if (body.result.length > 0 && transactions.length === 0) return null;
    return { transactions, total: transactions.length };
  } catch {
    return null;
  }
}
