import { describe, it, expect, beforeEach } from 'vitest';
import {
  ADDRESS,
  BASE,
  CHAIN_ID,
  mocks,
  request,
  resetEventsRouteMocks,
} from './helpers/eventsRoutesHarness';

const TRANSFER_TOPIC0 = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const TX_HASH = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const DATA_HEX = `0x${'ab'.repeat(64)}`;

const fixtureRow = {
  chainId: CHAIN_ID,
  contractAddress: ADDRESS,
  blockNumber: 123n,
  blockTimestamp: '2023-11-14T22:13:20.000Z',
  transactionHash: TX_HASH,
  transactionIndex: 5,
  logIndex: 4,
  eventName: 'Transfer',
  eventSignature: TRANSFER_TOPIC0,
  decodedArgs: '{"from":"0x1111111111111111111111111111111111111111"}',
  topic0: TRANSFER_TOPIC0,
  topic1: `0x${'11'.repeat(32)}`,
  topic2: null,
  topic3: null,
  data: DATA_HEX,
  isFinalized: true,
  indexedAt: '2023-11-14T22:14:00.000Z',
};

beforeEach(() => {
  resetEventsRouteMocks();
  mocks.getContractEvents.mockResolvedValue({
    events: [fixtureRow],
    total: 1,
    page: 1,
    pageSize: 50,
    totalPages: 1,
  });
});

describe('GET .../events raw log fields', () => {
  it('returns the stored raw log fields on every row, unmodified', async () => {
    const res = await request(BASE);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      events: Array<Record<string, unknown>>;
    };
    expect(body.events).toHaveLength(1);
    const row = body.events[0];

    expect(row.topic0).toBe(TRANSFER_TOPIC0);
    expect(row.topic1).toBe(`0x${'11'.repeat(32)}`);
    expect(row.topic2).toBeNull();
    expect(row.topic3).toBeNull();
    expect(row.data).toBe(DATA_HEX);
    expect(row.logIndex).toBe(4);
    expect(row.transactionIndex).toBe(5);
    expect(row.contractAddress).toBe(ADDRESS);
    expect(row.transactionHash).toBe(TX_HASH);
    expect(String(row.blockNumber)).toBe('123');
    expect(row.eventName).toBe('Transfer');
    expect(row.eventSignature).toBe(TRANSFER_TOPIC0);
    expect(row.isFinalized).toBe(true);
  });

  it('keeps null raw fields null for legacy rows instead of fabricating values', async () => {
    mocks.getContractEvents.mockResolvedValue({
      events: [
        {
          chainId: CHAIN_ID,
          contractAddress: ADDRESS,
          blockNumber: 99n,
          blockTimestamp: null,
          transactionHash: TX_HASH,
          transactionIndex: null,
          logIndex: 0,
          eventName: 'Unknown',
          eventSignature: null,
          decodedArgs: '{}',
          topic0: null,
          topic1: null,
          topic2: null,
          topic3: null,
          data: null,
          isFinalized: false,
          indexedAt: null,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
      totalPages: 1,
    });

    const res = await request(BASE);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: Array<Record<string, unknown>> };
    const row = body.events[0];
    for (const field of ['topic0', 'topic1', 'topic2', 'topic3', 'data']) {
      expect(row[field]).toBeNull();
    }
  });
});
