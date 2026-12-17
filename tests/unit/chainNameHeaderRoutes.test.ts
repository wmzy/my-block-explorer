/**
 * X-Chain-Name is set by every chain-scoped route. Node accepts only
 * Latin-1 in a header value, so a custom chain registered under a CJK or
 * emoji name used to throw ERR_INVALID_CHAR while writing the response —
 * a 500 on every chain-scoped endpoint of that chain. The helper
 * percent-encodes (UTF-8) what Latin-1 cannot carry; these tests pin the
 * encoder and prove one route per family answers 200 with a valid header
 * for a name that used to be fatal.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { chainNameHeaderValue } from '@/routes/chain-name-header';
import { resetRateLimiterState } from '@/middleware/rate-limit';

// CJK + emoji: 4-byte UTF-8 beyond Latin-1, and a surrogate pair.
const UNICODE_NAME = '本地测试链🚀';
const ENCODED = '%E6%9C%AC%E5%9C%B0%E6%B5%8B%E8%AF%95%E9%93%BE%F0%9F%9A%80';

const mocks = vi.hoisted(() => ({
  getAddressInfo: vi.fn(),
  getAddressTransactions: vi.fn(),
  getContractStats: vi.fn(),
  getContractSource: vi.fn(),
  getEventStatistics: vi.fn(),
  getStorageLayout: vi.fn(),
  search: vi.fn(),
}));

vi.mock('@/database/drizzle', () => ({ db: {} }));
vi.mock('@/config/chains', async importOriginal => {
  const actual = await importOriginal<typeof import('@/config/chains')>();
  return { ...actual, getChainName: () => UNICODE_NAME };
});
vi.mock('@/services/AddressService', () => ({
  addressService: {
    getAddressInfo: mocks.getAddressInfo,
    getAddressTransactions: mocks.getAddressTransactions,
  },
}));
vi.mock('@/services/RpcManager', () => ({ rpcManager: {} }));
vi.mock('@/services/ContractInteractionService', () => ({ contractInteractionService: {} }));
vi.mock('@/services/ContractSourceService', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/ContractSourceService')>();
  return {
    ...actual,
    contractSourceService: {
      ...actual.contractSourceService,
      getContractStats: mocks.getContractStats,
      getContractSource: mocks.getContractSource,
    },
  };
});
// Same shape as eventsRoutesErrorBodies.test.ts: the route wiring is under
// test, service semantics are not.
vi.mock('@/services/EventIndexingService', () => ({
  addIndexingRange: vi.fn(),
  updateIndexingRange: vi.fn(),
  deleteIndexingRange: vi.fn(),
  startIndexingRange: vi.fn(),
  pauseIndexingRange: vi.fn(),
  resumeIndexingRange: vi.fn(),
  getActiveRangeJob: vi.fn(),
  updateRangeStatus: vi.fn(),
  createRangeAll: vi.fn(),
  createRangeRecent: vi.fn(),
  createRangeFirst: vi.fn(),
  createRangeContinue: vi.fn(),
  createRangeCatchup: vi.fn(),
  getIndexingRanges: vi.fn(),
  getContractEvents: vi.fn(),
  getEventStatistics: mocks.getEventStatistics,
  getIndexingStatus: vi.fn(),
  buildEventFilterConditions: vi.fn(() => []),
}));
vi.mock('@/services/EventExportService', () => ({
  buildEventsCsv: vi.fn(),
  EXPORT_MAX_ROWS: 100_000,
  fetchFilteredEventsForExport: vi.fn(),
  getFilteredEventCount: vi.fn(),
}));
vi.mock('@/services/StorageLayoutService', () => ({
  storageLayoutService: { getStorageLayout: mocks.getStorageLayout },
}));
vi.mock('@/services/SearchService', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/SearchService')>();
  return { ...actual, searchService: { search: mocks.search } };
});

import addressesRoutes from '@/routes/addresses';
import contractsRoutes from '@/routes/contracts';
import eventsRoutes from '@/routes/events';
import searchRoutes from '@/routes/search';
import storageRoutes from '@/routes/storage';

const app = new Hono();
app.route('/', addressesRoutes);
app.route('/', contractsRoutes);
app.route('/', eventsRoutes);
app.route('/', searchRoutes);
app.route('/', storageRoutes);

const ADDRESS = '0x1111111111111111111111111111111111111111';

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimiterState();
  mocks.getAddressInfo.mockResolvedValue({ address: ADDRESS, balance: '0', txCount: 0 });
  mocks.getContractStats.mockResolvedValue({ total: 0, verified: 0 });
  mocks.getEventStatistics.mockResolvedValue({});
  mocks.getStorageLayout.mockResolvedValue({ found: true, layout: [], source: 'cache' });
  mocks.search.mockResolvedValue({
    found: false,
    query: 'eth',
    type: 'text',
    data: null,
    suggestions: [],
  });
});

describe('chainNameHeaderValue', () => {
  it('leaves printable ASCII and Latin-1 verbatim', () => {
    expect(chainNameHeaderValue('Chain 31337')).toBe('Chain 31337');
    expect(chainNameHeaderValue('Café Hernández')).toBe('Café Hernández');
    expect(chainNameHeaderValue('a~b !"#$&\'()*+,-./:;<=>?@[]^_`{|}')).toBe(
      'a~b !"#$&\'()*+,-./:;<=>?@[]^_`{|}',
    );
  });

  it('percent-encodes UTF-8 above Latin-1 and escapes % so the encoding is lossless', () => {
    expect(chainNameHeaderValue(UNICODE_NAME)).toBe(ENCODED);
    expect(chainNameHeaderValue('100% 本地')).toBe('100%25 %E6%9C%AC%E5%9C%B0');
    // Round-trips through the documented decoder.
    expect(decodeURIComponent(chainNameHeaderValue(UNICODE_NAME))).toBe(UNICODE_NAME);
  });

  it('encodes control characters instead of passing them to the header layer', () => {
    expect(chainNameHeaderValue('a\nb\tc')).toBe('a%0Ab%09c');
  });

  it('never throws on a lone surrogate (JSON can carry one)', () => {
    expect(() => chainNameHeaderValue('a\ud800b')).not.toThrow();
    // Encoded as U+FFFD's UTF-8 bytes, exactly like TextEncoder's replacer.
    expect(chainNameHeaderValue('a\ud800b')).toBe('a%EF%BF%BDb');
  });
});

describe('every chain-scoped route family answers with a valid X-Chain-Name', () => {
  const families: Array<[string, string]> = [
    ['addresses', `/chains/1/addresses/${ADDRESS}`],
    ['contracts', '/chains/1/contracts/stats'],
    ['events', `/chains/1/contracts/${ADDRESS}/events/statistics`],
    ['search', '/chains/1/search?q=eth'],
    ['storage', `/chains/1/contracts/${ADDRESS}/storage-layout`],
  ];

  for (const [family, path] of families) {
    it(`${family} answers 200 and sets the encoded header`, async () => {
      const res = await app.request(path);

      expect(res.status).toBe(200);
      expect(res.headers.get('X-Chain-Name')).toBe(ENCODED);
      // The header must be a legal header value: no code point above 0xFF.
      expect(
        [...(res.headers.get('X-Chain-Name') ?? '')].every(ch => ch.charCodeAt(0) <= 0xff),
      ).toBe(true);
    });
  }
});
