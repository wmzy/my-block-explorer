// Opt-in indexed transaction source: env parsing (opt-in, per chain) and
// the Etherscan-compatible `txlist` mapping. Any contract mismatch must
// resolve null so the caller falls back to the RPC heuristic.
import { describe, it, expect, vi, afterEach } from 'vitest';

import { indexedTxSourceFor, resetIndexedSourceCache } from '@/config/indexedSources';
import { fetchIndexedTransactions } from '@/services/IndexedTxService';

const SOURCE = { baseUrl: 'https://indexer.example/api', host: 'indexer.example' };
const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

function respond(body: unknown, status = 200): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
}

const okBody = {
  status: '1',
  result: [
    {
      hash: `0x${'ab'.repeat(32)}`,
      blockNumber: '123',
      timeStamp: '1759324823',
      from: '0x1111111111111111111111111111111111111111',
      to: '0x2222222222222222222222222222222222222222',
      value: '1000000000000000000',
      input: '0xa9059cbb0000',
    },
    {
      hash: `0x${'cd'.repeat(32)}`,
      blockNumber: '100',
      timeStamp: '1759324000',
      from: '0x1111111111111111111111111111111111111111',
      to: '',
      value: '0',
      input: '0x',
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
  resetIndexedSourceCache();
});

describe('indexed source configuration', () => {
  it('parses a per-chain map and exposes it by chain id', () => {
    const raw = '{"1":"https://eth.indexer.example/api","137":"http://localhost:4000/api"}';
    expect(indexedTxSourceFor(1, raw)).toEqual({
      baseUrl: 'https://eth.indexer.example/api',
      host: 'eth.indexer.example',
    });
    expect(indexedTxSourceFor(137, raw)?.host).toBe('localhost:4000');
    expect(indexedTxSourceFor(10, raw)).toBeNull();
  });

  it('ignores junk entries instead of half-configuring a source', () => {
    const raw = '{"abc":"https://x.example","0":"https://x.example","1":"ftp://x","2":42}';
    expect(indexedTxSourceFor(1, raw)).toBeNull();
    expect(indexedTxSourceFor(2, raw)).toBeNull();
    expect(indexedTxSourceFor(1, 'not json')).toBeNull();
  });
});

describe('fetchIndexedTransactions', () => {
  it('maps a valid Etherscan-compatible page (bigint blocks, ISO time, selector)', async () => {
    respond(okBody);

    const page = await fetchIndexedTransactions(SOURCE, ADDRESS, 25);

    expect(page).not.toBeNull();
    expect(page?.total).toBe(2);
    const [first, second] = page?.transactions ?? [];
    expect(first.blockNumber).toBe(123n);
    expect(first.timestamp).toBe('2025-10-01T13:20:23.000Z');
    expect(first.selector).toBe('0xa9059cbb');
    expect(first.value).toBe('1000000000000000000');
    expect(second.toAddress).toBe('');
    expect(second.selector).toBeNull();
  });

  it('resolves null on a non-success status or a malformed envelope', async () => {
    respond({ status: '0', result: 'No transactions found' });
    expect(await fetchIndexedTransactions(SOURCE, ADDRESS, 25)).toBeNull();

    respond({ status: '1', result: { not: 'an array' } });
    expect(await fetchIndexedTransactions(SOURCE, ADDRESS, 25)).toBeNull();

    respond('not json at all');
    expect(await fetchIndexedTransactions(SOURCE, ADDRESS, 25)).toBeNull();

    respond({}, 500);
    expect(await fetchIndexedTransactions(SOURCE, ADDRESS, 25)).toBeNull();
  });

  it('rejects a non-empty page whose rows all fail the contract', async () => {
    respond({ status: '1', result: [{ hash: '0xnothex' }] });
    expect(await fetchIndexedTransactions(SOURCE, ADDRESS, 25)).toBeNull();
  });

  it('keeps an honestly empty answer as data (no fallback scan)', async () => {
    respond({ status: '1', result: [] });
    const page = await fetchIndexedTransactions(SOURCE, ADDRESS, 25);
    expect(page).toEqual({ transactions: [], total: 0 });
  });
});
