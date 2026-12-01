/**
 * Integration tests for sorting and pagination API endpoints
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from '@/api-app';
import { getContractEvents } from '@/services/EventIndexingService';

// Mock the EventIndexingService to avoid database access
vi.mock('@/services/EventIndexingService', () => ({
  addIndexingRange: vi.fn(),
  getIndexingRanges: vi.fn().mockResolvedValue([]),
  updateIndexingRange: vi.fn(),
  deleteIndexingRange: vi.fn(),
  startIndexingRange: vi.fn(),
  pauseIndexingRange: vi.fn(),
  resumeIndexingRange: vi.fn(),
  getActiveRangeJob: vi.fn().mockReturnValue(false),
  // api-app calls this at module scope; it must resolve or import fails.
  reconcileInterruptedRanges: vi.fn().mockResolvedValue(undefined),
  getContractEvents: vi.fn().mockResolvedValue({
    events: [],
    total: 0,
    page: 1,
    pageSize: 50,
    totalPages: 0,
  }),
  getEventStatistics: vi.fn().mockResolvedValue({ totalEvents: 0, eventTypes: [] }),
  getIndexingStatus: vi.fn().mockResolvedValue({
    chainId: 1,
    contractAddress: '0x1234567890123456789012345678901234567890',
    status: 'idle',
    creationBlock: 0,
    lastIndexedBlock: 0,
    latestBlock: 0,
    lastFinalizedBlock: 0,
    totalEventsIndexed: 0,
    eventTypes: [],
  }),
  updateRangeStatus: vi.fn(),
}));

describe('Sorting and Pagination API Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('GET /api/chains/:chainId/contracts/:address/events', () => {
    const chainId = 1;
    const contractAddress = '0x1234567890123456789012345678901234567890';

    it('should return paginated events with default settings', async () => {
      const res = await app.request(`/api/chains/${chainId}/contracts/${contractAddress}/events`);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toMatchObject({
        chainId,
        chainName: expect.any(String),
        contractAddress: contractAddress.toLowerCase(),
        events: expect.any(Array),
        total: expect.any(Number),
        page: expect.any(Number),
        pageSize: expect.any(Number),
        totalPages: expect.any(Number),
        timestamp: expect.any(String),
      });
    });

    it('should support custom page size', async () => {
      const res = await app.request(
        `/api/chains/${chainId}/contracts/${contractAddress}/events?pageSize=20`,
      );
      expect(res.status).toBe(200);
    });

    it('should support event name filtering', async () => {
      const res = await app.request(
        `/api/chains/${chainId}/contracts/${contractAddress}/events?eventName=Transfer`,
      );
      expect(res.status).toBe(200);
    });

    it('should support block range filtering', async () => {
      const res = await app.request(
        `/api/chains/${chainId}/contracts/${contractAddress}/events?fromBlock=18000000&toBlock=18000100`,
      );
      expect(res.status).toBe(200);
    });

    it('should forward argFilters and topic filters to the service', async () => {
      const argFilters = encodeURIComponent('{"owner":"0xabc","value":1000,"active":true}');
      const res = await app.request(
        `/api/chains/${chainId}/contracts/${contractAddress}/events?argFilters=${argFilters}&topic0=0xAAA&topic2=0xbbb`,
      );
      expect(res.status).toBe(200);
      expect(vi.mocked(getContractEvents)).toHaveBeenCalledWith(
        chainId,
        contractAddress.toLowerCase(),
        expect.objectContaining({
          argFilters: { owner: '0xabc', value: 1000, active: true },
          topics: { topic0: '0xaaa', topic2: '0xbbb' },
        }),
      );
    });

    it('should reject non-scalar argFilters values with 400 instead of dropping them', async () => {
      // Dropping the non-scalar entries would run the query with the
      // surviving scalar filters and present the result as fully filtered.
      const argFilters = encodeURIComponent('{"owner":"0xabc","weird":null,"list":[1]}');
      const res = await app.request(
        `/api/chains/${chainId}/contracts/${contractAddress}/events?argFilters=${argFilters}`,
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe('invalid_arg_filters');
      expect(data.message).toContain('weird');
      expect(vi.mocked(getContractEvents)).not.toHaveBeenCalled();
    });

    it('should reject malformed argFilters with 400', async () => {
      const res = await app.request(
        `/api/chains/${chainId}/contracts/${contractAddress}/events?argFilters=${encodeURIComponent('{"owner":')}`,
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe('invalid_arg_filters');
    });

    it('should handle unsupported chain IDs', async () => {
      const res = await app.request(`/api/chains/99999/contracts/${contractAddress}/events`);
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(text).toContain('Unsupported chain');
    });

    it('should handle invalid contract addresses', async () => {
      const res = await app.request(`/api/chains/${chainId}/contracts/invalid-address/events`);
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(text).toContain('Invalid');
    });

    it('should return appropriate headers', async () => {
      const res = await app.request(`/api/chains/${chainId}/contracts/${contractAddress}/events`);
      expect(res.status).toBe(200);
      expect(res.headers.get('X-Data-Source')).toBe('database');
      expect(res.headers.get('X-Chain-Name')).toBe('Ethereum');
    });

    it('should validate pagination parameters loudly', async () => {
      const res = await app.request(
        `/api/chains/${chainId}/contracts/${contractAddress}/events?limit=invalid`,
      );
      // limit is a first-class unified pagination param now: junk 400s
      // instead of being silently ignored.
      expect(res.status).toBe(400);
    });
  });

  describe('Error handling', () => {
    const chainId = 1;
    const contractAddress = '0x1234567890123456789012345678901234567890';

    it('should handle malformed query parameters gracefully', async () => {
      const res = await app.request(
        `/api/chains/${chainId}/contracts/${contractAddress}/events?limit=abc&sort=invalid`,
      );
      expect(res.status).toBe(400);
    });

    it('should handle invalid contract addresses gracefully', async () => {
      const res = await app.request(`/api/chains/${chainId}/contracts/invalid-address/events`);
      expect(res.status).toBe(400);
    });

    it('should handle unsupported chain IDs gracefully', async () => {
      const res = await app.request(`/api/chains/99999/contracts/${contractAddress}/events`);
      expect(res.status).toBe(400);
    });
  });
});
