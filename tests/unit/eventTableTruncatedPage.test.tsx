import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import EventTable from '@/components/events/EventTable';
import { get } from '@/util/http';
import { setApiBase } from '@/util/apiBase';

vi.mock('@/util/http', () => ({
  get: vi.fn(),
}));

const ADDRESS = '0x1234567890123456789012345678901234567890';
const TOTAL = 60;

const serverEvent = (i: number) => ({
  blockNumber: 1_000_000 + i,
  blockTimestamp: 1_700_000_000 + i,
  transactionHash: `0x${String(i).padStart(64, '0')}`,
  logIndex: i,
  eventName: 'Transfer',
  decodedArgs: `{"seq":${i}}`,
});

const mockPagedServer = (total: number) => {
  vi.mocked(get).mockImplementation(async (url: string) => {
    const params = new URLSearchParams(url.split('?')[1] ?? '');
    const offset = Number(params.get('offset') ?? '0');
    const limit = Number(params.get('limit') ?? '50');
    const events = Array.from(
      { length: Math.max(0, Math.min(limit, total - offset)) },
      (_, i) => serverEvent(offset + i),
    );
    return {
      events,
      total,
      offset,
      limit,
      page: Math.floor(offset / limit) + 1,
      pageSize: limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  });
};

const renderTable = () =>
  render(<EventTable chainId={1} contractAddress={ADDRESS} />);

const rowCount = (): number => document.querySelectorAll('tbody tr').length;
const nextButton = (): HTMLElement =>
  Array.from(document.querySelectorAll('button')).find(b => b.title === 'Next page')!;

describe('EventTable pagination over a multi-page server result', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setApiBase('http://unit.test:1');
  });

  it('reaches the last page of a 60-event set instead of showing an empty one', async () => {
    mockPagedServer(TOTAL);
    renderTable();

    await waitFor(() => expect(screen.getByText(/Page 1 \/ 2/)).toBeDefined());
    expect(rowCount()).toBe(50);

    fireEvent.click(nextButton());

    await waitFor(() => {
      expect(screen.getByText(/Page 2 \/ 2/)).toBeDefined();
      expect(rowCount()).toBe(10);
    });
  });

  it('asks the server for the whole set when it will paginate it locally', async () => {
    mockPagedServer(TOTAL);
    renderTable();
    await waitFor(() => expect(screen.getByText(/Page 1 \/ 2/)).toBeDefined());

    const requested = vi.mocked(get).mock.calls.map(([url]) => url);
    const limits = requested.map(
      u => Number(new URLSearchParams(u.split('?')[1] ?? '').get('limit')),
    );
    expect(limits.some(size => size >= TOTAL)).toBe(true);
    expect(limits.filter(size => size >= TOTAL)).toHaveLength(1);
  });

  it('keeps every row reachable across both pages without duplicates', async () => {
    mockPagedServer(TOTAL);
    renderTable();
    await waitFor(() => expect(rowCount()).toBe(50));

    const blocks = () =>
      Array.from(document.querySelectorAll('tbody tr')).map(
        r => r.textContent?.match(/1,?0{3}[,\d]*/)?.[0]?.replace(/[^\d]/g, '') ?? '',
      );

    const firstPage = blocks();

    fireEvent.click(nextButton());
    await waitFor(() => expect(rowCount()).toBe(10));

    const all = [...firstPage, ...blocks()];
    expect(all).toHaveLength(TOTAL);
    expect(new Set(all).size).toBe(TOTAL);
    const asNumbers = all.map(Number).sort((a, b) => a - b);
    expect(asNumbers).toEqual(
      Array.from({ length: TOTAL }, (_, i) => 1_000_000 + i),
    );
  });
});
