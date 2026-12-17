// Watchlist panel behavior with the SERVER as the single source of truth:
// entries come from useWatchSubscriptions, adds/deletes go through the
// watch API, and the live-match scanner runs against the same rows.
// Honest notification-permission states and the block-scan cost guard are
// preserved. Notification + RPC client are faked.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import { getAddress } from 'viem';
import '@testing-library/jest-dom/vitest';
import Watchlist, { findWatchedMatches } from '@/views/Home/Watchlist';
import { ApiError } from '@/util/apiError';
import { createRpcClient } from '@/util/realTimeData';

const mocks = vi.hoisted(() => ({
  subscriptions: [] as Array<{
    chainId: number;
    address: string;
    label: string | null;
    lastProcessedBlock: string | null;
    webhookUrl: string | null;
    webhookStatus: string | null;
    webhookLastAt: string | null;
    createdAt: string | null;
    updatedAt: string | null;
  }>,
  refetch: vi.fn(async () => undefined),
  saveSubscription: vi.fn(),
  deleteSubscription: vi.fn(),
  apiBase: 'http://unit.test',
}));

let liveBlockHandler: ((block: { number: string; hash: string }) => void) | null = null;

vi.mock('@/services/liveChain', () => ({
  useLiveBlockEvents: (
    _chainId: number,
    onBlock: (block: { number: string; hash: string }) => void,
  ) => {
    liveBlockHandler = onBlock;
  },
  useWatchEvents: () => undefined,
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

vi.mock('@/util/apiBase', () => ({
  getApiBase: () => mocks.apiBase,
  onApiBaseChange: () => () => undefined,
}));

vi.mock('@/util/http', () => ({
  isBackendUnreachable: () => false,
}));

vi.mock('@/services/watch', () => ({
  WATCH_FEED_ITEMS: 10,
  useWatchSubscriptions: () => ({
    data: mocks.subscriptions,
    loading: false,
    fetching: false,
    error: undefined,
    refetch: mocks.refetch,
  }),
  saveWatchSubscription: mocks.saveSubscription,
  deleteWatchSubscription: mocks.deleteSubscription,
  fetchWatchEvents: vi.fn(async () => []),
  useWatchEvents: () => undefined,
  watchEventKey: (event: { chainId: number; txHash?: string | null; logIndex?: number }) =>
    `${event.chainId}:${event.txHash ?? ''}:${event.logIndex ?? 0}`,
}));

class FakeNotification {
  static instances: FakeNotification[] = [];
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn(async () => 'granted');
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  constructor(title: string, options?: NotificationOptions) {
    this.title = title;
    this.body = options?.body ?? '';
    this.tag = options?.tag ?? '';
    FakeNotification.instances.push(this);
  }
}

const WATCHED = getAddress('0x1111111111111111111111111111111111111111');
const TX_HASH = '0xtx0000000000000000000000000000000000000000000000000000000000001';

const subscription = (address: string) => ({
  chainId: 1,
  address: address.toLowerCase(),
  label: null,
  lastProcessedBlock: null,
  webhookUrl: null,
  webhookStatus: null,
  webhookLastAt: null,
  createdAt: null,
  updatedAt: null,
});

const renderPanel = async (live = true) => {
  const Panel = () => <Watchlist chainId={1} live={live} />;
  const view = render(
    <MemoryRouter
      routes={createRoutes([{ path: '/', component: () => Panel }])}
      initialEntries={['/']}
    >
      <View />
    </MemoryRouter>,
  );
  await screen.findByText('Watching (local backend)');
  return view;
};

const deliverLiveBlock = async (number = '100') => {
  await act(async () => {
    liveBlockHandler?.({ number, hash: '0xblock' });
  });
  await act(async () => {});
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  liveBlockHandler = null;
  mocks.subscriptions = [];
  mocks.apiBase = 'http://unit.test';
  mocks.saveSubscription.mockResolvedValue(subscription(WATCHED));
  mocks.deleteSubscription.mockResolvedValue(undefined);
  FakeNotification.instances = [];
  FakeNotification.permission = 'default';
  FakeNotification.requestPermission.mockResolvedValue('granted');
  vi.stubGlobal('Notification', FakeNotification);
  vi.mocked(createRpcClient).mockResolvedValue({
    getBlock: async () => ({
      transactions: [{ hash: TX_HASH, from: WATCHED, to: null }],
    }),
  } as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Watchlist panel - server-backed entries', () => {
  it('renders subscription rows and the single-source caveat', async () => {
    mocks.subscriptions = [subscription(WATCHED)];
    await renderPanel();

    expect(screen.getByTitle(WATCHED)).toBeInTheDocument();
    expect(screen.getByText(/Addresses come from the backend subscriptions/)).toBeInTheDocument();
    // No local store is read or written.
    expect(localStorage.getItem('be:watchlist')).toBeNull();
  });

  it('adds through the API and refetches, without a local mirror', async () => {
    await renderPanel();

    fireEvent.change(screen.getByLabelText('Address to watch'), {
      target: { value: WATCHED.toLowerCase() },
    });
    fireEvent.change(screen.getByLabelText('Watch label'), { target: { value: 'Treasury' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() =>
      expect(mocks.saveSubscription).toHaveBeenCalledWith(1, WATCHED.toLowerCase(), 'Treasury', undefined),
    );
    await waitFor(() => expect(mocks.refetch).toHaveBeenCalled());
    expect(localStorage.getItem('be:watchlist')).toBeNull();

    // The single-add form clears itself after a successful save. This is
    // a programmatic reset, so it only reaches the real Input through its
    // Control.
    expect(screen.getByLabelText('Address to watch')).toHaveValue('');
    expect(screen.getByLabelText('Watch label')).toHaveValue('');
  });

  it('surfaces the server refusal instead of a local fallback', async () => {
    mocks.saveSubscription.mockRejectedValue(new ApiError('Watchlist is full (25 addresses).', 400));
    await renderPanel();

    fireEvent.change(screen.getByLabelText('Address to watch'), {
      target: { value: WATCHED.toLowerCase() },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByText(/Watchlist is full/)).toBeInTheDocument();
  });

  it('removes through the API', async () => {
    mocks.subscriptions = [subscription(WATCHED)];
    await renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(mocks.deleteSubscription).toHaveBeenCalledWith(1, WATCHED.toLowerCase()));
  });
});

describe('Watchlist panel - live matching', () => {
  it('matches transactions of subscribed addresses and notifies when granted', async () => {
    FakeNotification.permission = 'granted';
    mocks.subscriptions = [subscription(WATCHED)];
    await renderPanel();

    await deliverLiveBlock('100');

    expect(await screen.findByText(/in block 100/)).toBeInTheDocument();
    expect(FakeNotification.instances).toHaveLength(1);
    expect(FakeNotification.instances[0]?.tag).toContain(TX_HASH);
  });

  it('does no block fetch when there are no subscriptions', async () => {
    await renderPanel();
    await deliverLiveBlock('100');

    expect(createRpcClient).not.toHaveBeenCalled();
  });

  it('surfaces a failed block read instead of implying "no matches"', async () => {
    mocks.subscriptions = [subscription(WATCHED)];
    vi.mocked(createRpcClient).mockResolvedValue({
      getBlock: async () => {
        throw new Error('rpc down');
      },
    } as never);
    await renderPanel();

    await deliverLiveBlock('100');

    expect(
      await screen.findByText(/Live matching could not read the newest block/),
    ).toBeInTheDocument();
  });

  it('clears the failure notice after the next block reads successfully', async () => {
    mocks.subscriptions = [subscription(WATCHED)];
    vi.mocked(createRpcClient).mockResolvedValueOnce({
      getBlock: async () => {
        throw new Error('rpc down');
      },
    } as never);
    await renderPanel();
    await deliverLiveBlock('100');
    await screen.findByText(/could not read the newest block/);

    await deliverLiveBlock('101');

    await waitFor(() =>
      expect(screen.queryByText(/could not read the newest block/)).not.toBeInTheDocument(),
    );
    expect(await screen.findByText(/in block 101/)).toBeInTheDocument();
  });

  it('keeps the pure matcher contract', () => {
    const watched = new Set([WATCHED.toLowerCase()]);
    expect(
      findWatchedMatches(
        [
          { hash: '0xa', from: WATCHED, to: null },
          { hash: '0xb', from: '0x2222222222222222222222222222222222222222', to: null },
        ],
        watched,
        5,
      ),
    ).toEqual([{ address: WATCHED.toLowerCase(), txHash: '0xa' }]);
  });
});

describe('Watchlist panel - notification permission', () => {
  it('requests permission via the explicit button and flips the copy', async () => {
    mocks.subscriptions = [subscription(WATCHED)];
    await renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Enable notifications' }));

    await waitFor(() => expect(screen.getByText('Notifications on.')).toBeInTheDocument());
    expect(FakeNotification.requestPermission).toHaveBeenCalled();
  });

  it('states the denied state honestly', async () => {
    FakeNotification.permission = 'denied';
    mocks.subscriptions = [subscription(WATCHED)];
    await renderPanel();

    expect(
      screen.getByText(/Blocked by the browser — re-enable site notifications/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).not.toBeInTheDocument();
  });

  it('renders the offline card without a backend', async () => {
    mocks.apiBase = '';
    await renderPanel();

    expect(screen.getByText(/Watching needs the local backend, which is not connected/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Address to watch')).not.toBeInTheDocument();
  });
});
