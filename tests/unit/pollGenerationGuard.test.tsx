import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, act, screen, fireEvent } from '@testing-library/react';
import EventStatistics from '@/components/events/EventStatistics';
import IndexingRangeManager from '@/components/events/IndexingRangeManager';
import { useGenerationGuard } from '@/util/useGenerationGuard';
import { clearAllCaches } from '@/util/useQuery';

const { mockGet, mockPost } = vi.hoisted(() => ({ mockGet: vi.fn(), mockPost: vi.fn() }));

vi.mock('@/util/http', () => ({
  get: mockGet,
  post: mockPost,
  del: vi.fn(),
}));

const CHAIN_ID = 1;
const ADDRESS = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;
const rangesUrl = `/api/chains/${CHAIN_ID}/contracts/${ADDRESS}/events/ranges`;
const statusUrl = `/api/chains/${CHAIN_ID}/contracts/${ADDRESS}/events/indexing-status`;

type Pending = { url: string; resolve: (value: unknown) => void };

let pending: Pending[] = [];

const settle = async (
  url: string,
  value: unknown,
  which: 'oldest' | 'newest',
): Promise<void> => {
  const matches = pending
    .map((entry, index) => ({ entry, index }))
    .filter(candidate => candidate.entry.url === url);
  if (matches.length === 0) throw new Error(`no pending request for ${url}`);
  const chosen = which === 'oldest' ? matches[0] : matches[matches.length - 1];
  const entry = pending.splice(chosen.index, 1)[0];
  await act(async () => {
    entry.resolve(value);
  });
};

const rangeFixture = (
  rangeId: number,
  from: number,
  to: number,
  currentBlock: number | null,
  status: 'indexing' | 'paused' = 'indexing',
) => ({
  chainId: CHAIN_ID,
  address: ADDRESS,
  rangeId,
  fromBlock: BigInt(from),
  toBlock: BigInt(to),
  direction: 'forward' as const,
  currentBlock: currentBlock === null ? null : BigInt(currentBlock),
  status,
  totalEventsIndexed: 0,
  errorMessage: null,
  priority: 0,
  createdAt: null,
  updatedAt: null,
});

const indexingStatus = (totalEventsIndexed: number) => ({
  chainId: CHAIN_ID,
  address: ADDRESS,
  status: 'indexing' as const,
  totalEventsIndexed,
  totalBlocks: 0,
  lastProcessedBlock: 0,
  createdAt: null,
  updatedAt: null,
  errorMessage: null,
  eventTypes: [],
  rangesCompleted: 0,
  rangesIndexing: 1,
  rangesPending: 0,
  rangesPaused: 0,
  rangesError: 0,
});

beforeEach(() => {
  pending = [];
  clearAllCaches();
  mockGet.mockReset().mockImplementation(
    (url: string) =>
      new Promise(resolve => {
        pending.push({ url, resolve });
      }),
  );
  mockPost.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useGenerationGuard (shared claim-based guard)', () => {
  it('only the newest claim is current', () => {
    const { result } = renderHook(() => useGenerationGuard());
    const first = result.current.claim();
    const second = result.current.claim();
    expect(result.current.isCurrent(first)).toBe(false);
    expect(result.current.isCurrent(second)).toBe(true);
  });

  it('invalidate kills every outstanding claim at once', () => {
    const { result } = renderHook(() => useGenerationGuard());
    const id = result.current.claim();
    act(() => {
      result.current.invalidate();
    });
    expect(result.current.isCurrent(id)).toBe(false);
  });

  it('unmount invalidates in-flight runs', () => {
    const { result, unmount } = renderHook(() => useGenerationGuard());
    const id = result.current.claim();
    unmount();
    expect(result.current.isCurrent(id)).toBe(false);
  });
});

describe('EventStatistics status guard (hand-rolled half)', () => {
  it('a superseded status tick cannot overwrite the newest tick', async () => {
    vi.useFakeTimers();
    render(<EventStatistics chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    await settle(statusUrl, indexingStatus(1_000), 'oldest');
    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 15)] }, 'oldest');
    expect(screen.getByText('1,000')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });

    await settle(statusUrl, indexingStatus(9_000), 'newest');
    await settle(rangesUrl, { ranges: [rangeFixture(1, 100, 200, 150)] }, 'newest');
    await settle(statusUrl, indexingStatus(2_222), 'oldest');

    expect(screen.queryByText('2,222')).toBeNull();
    expect(screen.getByText('9,000')).toBeInTheDocument();
  });
});

describe('EventStatistics ranges guard (query layer)', () => {
  it('a shared tick settling after a manual refetch cannot repaint the older snapshot', async () => {
    vi.useFakeTimers();
    render(<EventStatistics chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    await settle(statusUrl, indexingStatus(1_000), 'oldest');
    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 15)] }, 'oldest');
    expect(screen.getByText(/6\s*\/\s*11/)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    await settle(statusUrl, indexingStatus(1_000), 'oldest');
    fireEvent.click(screen.getByTitle('Refresh'));
    await act(async () => {});

    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 20)] }, 'newest');
    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 12)] }, 'oldest');

    expect(screen.getByText(/11\s*\/\s*11/)).toBeInTheDocument();
    expect(screen.queryByText(/3\s*\/\s*11/)).toBeNull();
  });
});

describe('IndexingRangeManager ranges guard (query layer)', () => {
  it('a shared tick settling after a mutation refetch cannot repaint the older snapshot', async () => {
    vi.useFakeTimers();
    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    await act(async () => {});

    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 15)] }, 'oldest');
    await settle(statusUrl, { latestBlock: 20 }, 'oldest');
    expect(screen.getByText('#10 - 20')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await act(async () => {});

    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 15, 'paused')] }, 'newest');
    await settle(statusUrl, { latestBlock: 20 }, 'newest');
    await settle(rangesUrl, { ranges: [rangeFixture(1, 300, 400, 350)] }, 'oldest');

    expect(screen.queryByText('#300 - 400')).toBeNull();
    expect(screen.getByText('#10 - 20')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    expect(pending.filter(entry => entry.url === statusUrl)).toHaveLength(0);
  });
});

describe('eventsRanges single-flight (both panels on one poll)', () => {
  it('both panels mounted share ONE ranges request — at mount and per tick', async () => {
    vi.useFakeTimers();
    render(<EventStatistics chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    await act(async () => {});

    expect(pending.filter(entry => entry.url === rangesUrl)).toHaveLength(1);

    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 15)] }, 'oldest');
    await settle(statusUrl, indexingStatus(1_000), 'oldest');
    await settle(statusUrl, { latestBlock: 20 }, 'oldest');
    expect(screen.getByText('#10 - 20')).toBeInTheDocument();
    expect(screen.getByText('1,000')).toBeInTheDocument();

    mockGet.mockImplementation(async (url: string) => {
      if (url === rangesUrl) return { ranges: [rangeFixture(1, 10, 20, 16)] };
      return indexingStatus(1_000);
    });
    mockGet.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });

    const callsTo = (url: string) => mockGet.mock.calls.filter(([u]) => u === url).length;
    expect(callsTo(rangesUrl)).toBe(1);
    expect(callsTo(statusUrl)).toBe(2);
  });

  it('a tick whose request has not settled is never piled onto', async () => {
    vi.useFakeTimers();
    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    await act(async () => {});

    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 15)] }, 'oldest');
    await settle(statusUrl, { latestBlock: 20 }, 'oldest');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });

    expect(pending.filter(entry => entry.url === rangesUrl)).toHaveLength(1);
  });

  it('the shared interval dies with its last member', async () => {
    vi.useFakeTimers();
    const { unmount: unmountStatistics } = render(
      <EventStatistics chainId={CHAIN_ID} contractAddress={ADDRESS} />,
    );
    const { unmount: unmountRanges } = render(
      <IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />,
    );
    await act(async () => {});

    await settle(rangesUrl, { ranges: [rangeFixture(1, 10, 20, 15)] }, 'oldest');
    await settle(statusUrl, indexingStatus(1_000), 'oldest');
    await settle(statusUrl, { latestBlock: 20 }, 'oldest');

    unmountStatistics();
    unmountRanges();
    mockGet.mockClear();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(mockGet).not.toHaveBeenCalled();
  });
});
