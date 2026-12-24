import { describe, it, expect, vi, afterEach } from 'vitest';

import {
  allIndexedTxSources,
  indexedTxSourceFor,
  resetIndexedSourceCache,
} from '@/config/indexedSources';
import { classifyTxListResponse, fetchIndexedTransactions } from '@/services/IndexedTxService';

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

  it('enumerates every configured source by chain id', () => {
    const raw = '{"10":"https://op.indexer.example/api","1":"https://eth.indexer.example/api"}';

    // Integer-like object keys enumerate in ascending numeric order.
    expect([...allIndexedTxSources(raw).entries()]).toEqual([
      [1, { baseUrl: 'https://eth.indexer.example/api', host: 'eth.indexer.example' }],
      [10, { baseUrl: 'https://op.indexer.example/api', host: 'op.indexer.example' }],
    ]);
    expect(allIndexedTxSources('not json').size).toBe(0);
  });
});

describe('classifyTxListResponse', () => {
  it('classifies a status-1 array result as rows', () => {
    const rows = [{ hash: '0xabc' }];
    expect(classifyTxListResponse({ status: '1', result: rows })).toEqual({
      kind: 'rows',
      rows,
    });
    expect(classifyTxListResponse({ status: '1', result: [] })).toEqual({ kind: 'rows', rows: [] });
  });

  it('classifies status-0 no-transactions answers as empty (message, string result, empty array)', () => {
    expect(
      classifyTxListResponse({ status: '0', message: 'No transactions found', result: '' }),
    ).toEqual({ kind: 'empty' });
    expect(classifyTxListResponse({ status: '0', result: 'No transactions found' })).toEqual({
      kind: 'empty',
    });
    expect(classifyTxListResponse({ status: '0', message: 'NOTOK', result: [] })).toEqual({
      kind: 'empty',
    });
  });

  it('classifies NOTOK and non-object bodies as errors carrying the provider message', () => {
    const notok = classifyTxListResponse({
      status: '0',
      message: 'NOTOK',
      result: 'Invalid API Key',
    });
    expect(notok.kind).toBe('error');
    if (notok.kind === 'error') {
      expect(notok.message).toContain('NOTOK');
      expect(notok.message).toContain('Invalid API Key');
    }

    expect(classifyTxListResponse(null).kind).toBe('error');
    expect(classifyTxListResponse([]).kind).toBe('error');
    expect(classifyTxListResponse({ status: '1', result: 'not an array' }).kind).toBe('error');

    const long = classifyTxListResponse({
      status: '0',
      message: 'NOTOK',
      result: `Invalid API Key ${'x'.repeat(500)}`,
    });
    expect(long.kind).toBe('error');
    if (long.kind === 'error') expect(long.message.length).toBeLessThanOrEqual(200);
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

  it('resolves null on a NOTOK envelope or a malformed response', async () => {
    respond({ status: '0', message: 'NOTOK', result: 'Invalid API Key' });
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
    expect(await fetchIndexedTransactions(SOURCE, ADDRESS, 25)).toEqual({
      transactions: [],
      total: 0,
    });

    respond({ status: '0', message: 'No transactions found', result: 'No transactions found' });
    expect(await fetchIndexedTransactions(SOURCE, ADDRESS, 25)).toEqual({
      transactions: [],
      total: 0,
    });

    respond({ status: '0', message: 'No transactions found', result: [] });
    expect(await fetchIndexedTransactions(SOURCE, ADDRESS, 25)).toEqual({
      transactions: [],
      total: 0,
    });
  });
});
