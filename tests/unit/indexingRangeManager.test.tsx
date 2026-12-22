import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import IndexingRangeManager, {
  estimateRangeEta,
  furthestIndexedBlock,
  recordEtaSample,
} from '@/components/events/IndexingRangeManager';
import { describeApiError } from '@/util/adminGate';
import { toast } from 'haze-ui';
import { ApiError } from '@/util/apiError';
import { clearAllCaches } from '@/util/useQuery';

const { mockGet, mockPost, mockDel } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPost: vi.fn(),
  mockDel: vi.fn(),
}));

vi.mock('@/util/http', () => ({
  get: mockGet,
  post: mockPost,
  del: mockDel,
}));

const CHAIN_ID = 1;
const ADDRESS = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;

const rangesUrl = `/api/chains/${CHAIN_ID}/contracts/${ADDRESS}/events/ranges`;
const quickUrl = `${rangesUrl}/quick`;
const statusUrl = `${rangesUrl.replace(/\/ranges$/, '')}/indexing-status`;

type RangeStatus = 'pending' | 'indexing' | 'paused' | 'completed' | 'error';

type RangeFixture = {
  chainId: number;
  address: string;
  rangeId: number;
  fromBlock: bigint;
  toBlock: bigint;
  direction: 'forward' | 'backward';
  currentBlock: bigint | null;
  status: RangeStatus;
  totalEventsIndexed: number;
  errorMessage: string | null;
  priority: number;
  createdAt: Date | null;
  updatedAt: Date | null;
};

const range = (
  rangeId: number,
  from: number,
  to: number,
  status: RangeStatus,
  currentBlock: number | null = null,
): RangeFixture => ({
  chainId: CHAIN_ID,
  address: ADDRESS,
  rangeId,
  fromBlock: BigInt(from),
  toBlock: BigInt(to),
  direction: 'forward',
  currentBlock: currentBlock === null ? null : BigInt(currentBlock),
  status,
  totalEventsIndexed: 0,
  errorMessage: null,
  priority: 0,
  createdAt: null,
  updatedAt: null,
});

let rangesFixture: RangeFixture[] = [];
let headFixture = 0;

beforeEach(() => {
  rangesFixture = [];
  headFixture = 0;
  clearAllCaches();
  mockGet.mockReset().mockImplementation(async (url: string) => {
    if (url === rangesUrl) return { ranges: rangesFixture };
    if (url === statusUrl) return { latestBlock: headFixture };
    return {};
  });
  mockPost.mockReset().mockResolvedValue({});
  mockDel.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.danger).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('creation-block honesty', () => {
  it.each([undefined, null, 0])(
    'renders "unknown" instead of a fabricated #0 for creationBlock %s',
    async creationBlock => {
      render(
        <IndexingRangeManager
          chainId={CHAIN_ID}
          contractAddress={ADDRESS}
          creationBlock={creationBlock}
        />,
      );

      await screen.findByText('Contract creation block: unknown');

      expect(screen.queryByText(/created at block/)).toBeNull();
    },
  );

  it('renders the creation block when it is known', async () => {
    render(
      <IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} creationBlock={123456} />,
    );

    await screen.findByText(`Contract created at block #${(123456).toLocaleString()}`);
  });

  it('does not use 0 as the From Block placeholder when creation is unknown', async () => {
    render(
      <IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} creationBlock={null} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));

    expect(screen.getByPlaceholderText('start block (or earliest)')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('0 (or earliest)')).toBeNull();
  });
});

describe('Catch up to head', () => {
  it('is visible when ranges exist and the head is ahead of the furthest indexed toBlock', async () => {
    rangesFixture = [range(1, 300, 400, 'completed', 400)];
    headFixture = 500;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    expect(await screen.findByRole('button', { name: 'Catch up to head' })).toBeEnabled();
  });

  it('is hidden when the furthest range already reaches the head', async () => {
    rangesFixture = [range(1, 300, 400, 'completed', 400)];
    headFixture = 400;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    await screen.findByText('Up to date');
    expect(screen.queryByRole('button', { name: 'Catch up to head' })).toBeNull();
  });

  it('is hidden when no ranges exist', async () => {
    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    await screen.findByText(/No indexing ranges configured/);
    expect(screen.queryByRole('button', { name: 'Catch up to head' })).toBeNull();
  });

  it('creates the catchup range via the auto-starting quick endpoint and refreshes the list', async () => {
    rangesFixture = [range(1, 300, 400, 'completed', 400)];
    headFixture = 500;
    mockPost.mockImplementation(async (url: string) => {
      if (url === quickUrl) {
        rangesFixture = [...rangesFixture, range(9, 400, 500, 'indexing', 405)];
        return { rangeId: 9, fromBlock: 400, toBlock: 500, started: true };
      }
      return {};
    });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Catch up to head' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'catchup',
        blockCount: undefined,
        abi: undefined,
      }),
    );
    expect(mockPost).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Indexing started: blocks 400 - 500'),
    );
    await screen.findByText('#400 - 500');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Catch up to head' })).toBeNull(),
    );
  });

  it('is disabled and relabelled while the catchup range is being created', async () => {
    rangesFixture = [range(1, 300, 400, 'completed', 400)];
    headFixture = 500;
    let resolveQuick: (value: { rangeId: number }) => void = () => {};
    mockPost.mockImplementation(
      (url: string) =>
        url === quickUrl &&
        new Promise(resolve => {
          resolveQuick = resolve;
        }),
    );

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Catch up to head' }));

    expect(await screen.findByRole('button', { name: 'Catching up...' })).toBeDisabled();

    await act(async () => {
      resolveQuick({ rangeId: 9 });
    });
  });

  it('surfaces the 400 "No previous range found" contract error verbatim', async () => {
    rangesFixture = [range(1, 300, 400, 'completed', 400)];
    headFixture = 500;
    mockPost.mockImplementation((url: string) => {
      if (url === quickUrl) {
        return Promise.reject(new ApiError('No previous range found. Cannot catch up.', 400));
      }
      return Promise.resolve({});
    });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Catch up to head' }));

    await waitFor(() =>
      expect(vi.mocked(toast.danger)).toHaveBeenCalledWith(
        'No previous range found. Cannot catch up.',
      ),
    );
  });
});

describe('First Blocks with unknown creation', () => {
  it('is pre-disabled with an explanatory title instead of offering the 400-ing POST', async () => {
    render(
      <IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} creationBlock={null} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const firstBlocks = screen.getByRole('button', { name: 'First Blocks' });
    expect(firstBlocks).toBeDisabled();
    expect(firstBlocks).toHaveAttribute('title', 'Contract creation block unknown');

    fireEvent.click(firstBlocks);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('is enabled once the creation block is known', async () => {
    render(
      <IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} creationBlock={1234} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    expect(screen.getByRole('button', { name: 'First Blocks' })).toBeEnabled();
  });
});

describe('Continue with no previous range', () => {
  it('is pre-disabled with an explanatory title when the range list is empty', async () => {
    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const continueBtn = screen.getByRole('button', { name: 'Continue' });
    expect(continueBtn).toBeDisabled();
    expect(continueBtn).toHaveAttribute('title', 'No previous range yet');

    fireEvent.click(continueBtn);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('is enabled once at least one range exists', async () => {
    rangesFixture = [range(1, 300, 400, 'completed', 400)];
    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });
});

describe('Add-Range To-Block placeholder', () => {
  it('prefills the chain head, not the furthest already-indexed block', async () => {
    rangesFixture = [range(1, 300, 400, 'completed', 400)];
    headFixture = 5234;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));

    expect(screen.getByPlaceholderText('5234')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('400')).toBeNull();
  });
});

describe('Pause transient state', () => {
  it('shows a disabled Pausing… until the polled status flips away from indexing', async () => {
    vi.useFakeTimers();
    rangesFixture = [range(5, 300, 400, 'indexing', 350)];
    headFixture = 400;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    await act(async () => {});

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await act(async () => {});

    expect(screen.getByRole('button', { name: 'Pausing...' })).toBeDisabled();

    rangesFixture = [range(5, 300, 400, 'paused', 350)];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(screen.queryByRole('button', { name: 'Pausing...' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeEnabled();
  });

  it('clears the transient state when the pause request fails', async () => {
    rangesFixture = [range(5, 300, 400, 'indexing', 350)];
    headFixture = 400;
    mockPost.mockRejectedValueOnce(new ApiError('Pause rejected', 500));

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Pausing...' })).toBeNull();
    expect(vi.mocked(toast.danger)).toHaveBeenCalledWith('Pause rejected');
  });
});

describe('quick create auto-start toasts', () => {
  it('reports indexing as started when the backend auto-start kicked off', async () => {
    mockPost.mockResolvedValue({ rangeId: 3, fromBlock: 100, toBlock: 200, started: true });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recent Blocks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'recent',
        blockCount: 1000,
        abi: undefined,
      }),
    );
    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Indexing started: blocks 100 - 200'),
    );
  });

  it('falls back to a created-with-reason toast when auto-start could not run', async () => {
    mockPost.mockResolvedValue({
      rangeId: 3,
      fromBlock: 100,
      toBlock: 200,
      started: false,
      startError: 'No ABI available — the range stays pending.',
    });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recent Blocks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
        'Range created: blocks 100 - 200 — not started: No ABI available — the range stays pending.',
      ),
    );
  });

  it('appends the truncation note when the backend clamped toBlock to the head', async () => {
    mockPost.mockResolvedValue({
      rangeId: 3,
      fromBlock: 100,
      toBlock: 20_000_000,
      truncatedToBlock: 20_000_000,
      started: true,
    });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Index recent' }));

    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
        'Indexing started: blocks 100 - 20,000,000 — toBlock exceeds chain head 20,000,000 — truncated',
      ),
    );
  });
});

describe('admin-token 403 guidance', () => {
  it('appends the RPC admin-token pointer to 403 mutation failures', async () => {
    rangesFixture = [range(2, 100, 200, 'pending')];
    mockPost.mockRejectedValueOnce(new ApiError('Invalid admin token.', 403));

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));

    await waitFor(() =>
      expect(vi.mocked(toast.danger)).toHaveBeenCalledWith(
        'Invalid admin token. — Set it via ⚙️ RPC → Admin token (stored in this browser)',
      ),
    );
  });

  it('surfaces non-403 API errors verbatim and non-API errors via the fallback', () => {
    expect(describeApiError(new ApiError('boom', 500), 'Failed to add range')).toBe('boom');
    expect(describeApiError(new Error('network'), 'Failed to add range')).toBe(
      'Failed to add range',
    );
    expect(describeApiError('nope', 'Failed to delete range')).toBe('Failed to delete range');
  });
});

describe('one action per range state', () => {
  it('renders a single Resume (continues from checkpoint) for error ranges, with no Start', async () => {
    rangesFixture = [range(4, 100, 200, 'error', 150)];

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    const resume = await screen.findByRole('button', {
      name: 'Resume (continues from checkpoint)',
    });
    expect(resume).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  });

  it('renders Start for pending and plain Resume for paused ranges', async () => {
    rangesFixture = [range(2, 100, 200, 'pending'), range(3, 300, 400, 'paused', 350)];

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    expect(await screen.findByRole('button', { name: 'Start' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Resume (continues from checkpoint)' })).toBeNull();
  });
});

describe('cold-start empty state quick actions', () => {
  it('offers one-click Index everything / Index recent when no ranges exist', async () => {
    mockPost.mockResolvedValue({ rangeId: 1, fromBlock: 0, toBlock: 5000, started: true });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    const everything = await screen.findByRole('button', { name: 'Index everything' });
    expect(screen.getByRole('button', { name: 'Index recent' })).toBeEnabled();

    fireEvent.click(everything);

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'all',
        blockCount: undefined,
        abi: undefined,
      }),
    );
    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Indexing started: blocks 0 - 5,000'),
    );
  });

  it('runs the recent quick mode from the Index recent button', async () => {
    mockPost.mockResolvedValue({ rangeId: 1, fromBlock: 4000, toBlock: 5000, started: true });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Index recent' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'recent',
        blockCount: 1000,
        abi: undefined,
      }),
    );
  });
});

describe('full-history gate (Index everything)', () => {
  it('arms the gate before any POST when the known head makes the span huge', async () => {
    rangesFixture = [range(1, 300, 400, 'completed', 400)];
    headFixture = 20_000_000;
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockDel.mockImplementation(async () => {
      rangesFixture = [];
      return {};
    });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Index everything' }));

    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Full history spans about 20M blocks (20,000,000) — indexing may take hours to days.',
    );
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Index everything' }));
    expect(mockPost).not.toHaveBeenCalled();

    fireEvent.click(checkbox);
    mockPost.mockResolvedValue({ rangeId: 5, fromBlock: 0, toBlock: 20_000_000, started: true });
    fireEvent.click(screen.getByRole('button', { name: 'Index everything' }));
    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'all',
        blockCount: undefined,
        abi: undefined,
        confirmFullHistory: true,
      }),
    );
    expect(mockPost).toHaveBeenCalledTimes(1);
    confirmSpy.mockRestore();
  });

  it('arms the gate from the backend refusal when the local head is unknown (cold start)', async () => {
    mockPost.mockImplementation((url: string) => {
      if (url === quickUrl) {
        return Promise.reject(
          new ApiError(
            'Indexing the full history spans about 20,000,000 blocks — confirm with confirmFullHistory: true',
            400,
            undefined,
            {
              reason: 'full-history-unconfirmed',
              spanBlocks: 20_000_000,
              fromBlock: 0,
              head: 20_000_000,
            },
          ),
        );
      }
      return Promise.resolve({});
    });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Index everything' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith(quickUrl, {
      mode: 'all',
      blockCount: undefined,
      abi: undefined,
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Full history spans about 20M blocks/,
    );
    expect(vi.mocked(toast.danger)).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('checkbox'));
    mockPost.mockResolvedValue({ rangeId: 5, fromBlock: 0, toBlock: 20_000_000, started: true });
    fireEvent.click(screen.getByRole('button', { name: 'Index everything' }));
    await waitFor(() =>
      expect(mockPost).toHaveBeenLastCalledWith(quickUrl, {
        mode: 'all',
        blockCount: undefined,
        abi: undefined,
        confirmFullHistory: true,
      }),
    );
  });
});

describe('manual add truncation notice', () => {
  it('shows an inline notice when the backend clamped toBlock to the chain head', async () => {
    mockPost.mockResolvedValue({ truncatedToBlock: 123 });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '100' } });
    fireEvent.change(toInput, { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'toBlock exceeds chain head 123 — truncated',
    );
  });

  it('shows no notice when the range was stored unchanged', async () => {
    mockPost.mockResolvedValue({});

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '100' } });
    fireEvent.change(toInput, { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('client-side overlap precheck', () => {
  it('gates an overlapping manual create behind a Create anyway second click', async () => {
    rangesFixture = [range(7, 30000, 40000, 'completed', 40000)];
    headFixture = 50000;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '35000' } });
    fireEvent.change(toInput, { target: { value: '45000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));

    expect(mockPost).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        'Overlaps existing range #7 (30,000–40,000) — events in the overlap will be indexed twice',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create anyway' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Create anyway' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith(rangesUrl, {
      fromBlock: 35000,
      toBlock: 45000,
      direction: 'forward',
    });
  });

  it('creates a non-overlapping manual range in one click with no warning', async () => {
    rangesFixture = [range(7, 30000, 40000, 'completed', 40000)];
    headFixture = 50000;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '45000' } });
    fireEvent.change(toInput, { target: { value: '48000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/Overlaps existing range/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create anyway' })).toBeNull();
  });

  it('never gates the continue quick mode — its inclusive boundary re-touch is by design', async () => {
    rangesFixture = [range(7, 30000, 40000, 'completed', 40000)];
    headFixture = 50000;
    mockPost.mockResolvedValue({ rangeId: 9, fromBlock: 40000, toBlock: 41000, started: true });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'continue',
        blockCount: 1000,
        abi: undefined,
      }),
    );
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Overlaps existing range/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create anyway' })).toBeNull();
  });

  it('gates the all quick mode against any existing range', async () => {
    rangesFixture = [range(7, 30000, 40000, 'completed', 40000)];
    headFixture = 50000;

    render(
      <IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} creationBlock={1000} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Index All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.getByText(/Overlaps existing range #7/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create anyway' })).toBeEnabled();
  });

  it('gates the recent quick mode — its head-anchored window is not overlap-free', async () => {
    rangesFixture = [range(8, 49000, 50000, 'completed', 50000)];
    headFixture = 50000;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recent Blocks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.getByText(/Overlaps existing range #8/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create anyway' }));
    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'recent',
        blockCount: 1000,
        abi: undefined,
      }),
    );
  });

  it('never gates catchup even when ranges exist', async () => {
    rangesFixture = [range(7, 30000, 40000, 'completed', 40000)];
    headFixture = 50000;
    mockPost.mockResolvedValue({ rangeId: 9, fromBlock: 40000, toBlock: 50000, started: true });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Catch up to head' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'catchup',
        blockCount: undefined,
        abi: undefined,
      }),
    );
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Overlaps existing range/)).toBeNull();
  });

  it('resets the armed manual confirmation when the gated inputs change', async () => {
    rangesFixture = [range(7, 30000, 40000, 'completed', 40000)];
    headFixture = 50000;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '35000' } });
    fireEvent.change(toInput, { target: { value: '45000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));
    expect(screen.getByRole('button', { name: 'Create anyway' })).toBeEnabled();

    fireEvent.change(fromInput, { target: { value: '36000' } });
    expect(screen.queryByText(/Overlaps existing range/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Add Range' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));
    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.getByText(/Overlaps existing range #7/)).toBeInTheDocument();
  });

  it('resets the quick gate when the selected quick mode changes', async () => {
    rangesFixture = [range(7, 49000, 50000, 'completed', 50000)];
    headFixture = 50000;

    render(
      <IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} creationBlock={1000} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recent Blocks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByText(/Overlaps existing range #7/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'First Blocks' }));
    expect(screen.queryByText(/Overlaps existing range/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(quickUrl, {
        mode: 'first',
        blockCount: 1000,
        abi: undefined,
      }),
    );
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
});

describe('typed block bounds are parsed strictly', () => {
  it('rejects scientific notation in From Block instead of creating block 40000', async () => {
    headFixture = 50000;
    mockPost.mockResolvedValue({ rangeId: 9, fromBlock: 40000, toBlock: 45000 });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '4e4' } });
    fireEvent.change(toInput, { target: { value: '45000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));

    expect(mockPost).not.toHaveBeenCalled();
    expect(toast.danger).toHaveBeenCalledWith(
      'Please enter valid block numbers or tags (latest, finalized, safe, earliest)',
    );
  });

  it('rejects a trailing-suffix bound instead of truncating to its prefix', async () => {
    headFixture = 50000;
    mockPost.mockResolvedValue({ rangeId: 9, fromBlock: 100, toBlock: 200 });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '100' } });
    fireEvent.change(toInput, { target: { value: '200abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));

    expect(mockPost).not.toHaveBeenCalled();
  });

  it('rejects a decimal fraction instead of truncating it', async () => {
    headFixture = 50000;
    mockPost.mockResolvedValue({ rangeId: 9, fromBlock: 100, toBlock: 200 });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '100' } });
    fireEvent.change(toInput, { target: { value: '200.9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));

    expect(mockPost).not.toHaveBeenCalled();
  });

  it('still creates the range for a plain numeric pair (unchanged happy path)', async () => {
    headFixture = 50000;
    mockPost.mockResolvedValue({ rangeId: 9, fromBlock: 35000, toBlock: 45000 });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    const [fromInput, toInput] = screen.getAllByRole('textbox');
    fireEvent.change(fromInput, { target: { value: '35000' } });
    fireEvent.change(toInput, { target: { value: '45000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Range' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith(rangesUrl, {
      fromBlock: 35000,
      toBlock: 45000,
      direction: 'forward',
    }));
  });

  it('rejects a junk quick block count instead of defaulting it to a real span', async () => {
    headFixture = 50000;
    mockPost.mockResolvedValue({ rangeId: 9, fromBlock: 40000, toBlock: 50000 });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recent Blocks' }));
    fireEvent.change(screen.getByPlaceholderText('Count'), {
      target: { value: '1e3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(mockPost).not.toHaveBeenCalled();
    expect(toast.danger).toHaveBeenCalledWith('Please enter a valid block count');
  });
});

describe('staleness furthest-indexed-block', () => {
  it('returns null when nothing has been indexed (all pending, or no ranges)', () => {
    expect(furthestIndexedBlock([])).toBeNull();
    expect(
      furthestIndexedBlock([range(1, 0, 1000, 'pending'), range(2, 2000, 5000, 'pending')]),
    ).toBeNull();
  });

  it('ignores pending ranges even when one spans past the walked checkpoint', () => {
    expect(
      furthestIndexedBlock([
        range(1, 0, 50000, 'pending'),
        range(2, 30000, 40000, 'paused', 35123),
      ]),
    ).toBe(35123);
  });

  it('counts every checkpointed status through its walked block', () => {
    expect(furthestIndexedBlock([range(1, 100, 200, 'indexing', 150)])).toBe(150);
    expect(furthestIndexedBlock([range(1, 100, 200, 'error', 150)])).toBe(150);
  });

  it('counts a completed range through its full span', () => {
    expect(furthestIndexedBlock([range(1, 30000, 40000, 'completed', 40000)])).toBe(40000);
  });

  it('counts a backward walk through its covered high side (toBlock)', () => {
    expect(
      furthestIndexedBlock([{ ...range(1, 30000, 40000, 'paused', 35000), direction: 'backward' }]),
    ).toBe(40000);
  });

  it('clips a runaway checkpoint into the range bounds', () => {
    expect(furthestIndexedBlock([range(1, 100, 200, 'error', 999)])).toBe(200);
  });
});

describe('staleness banner honesty', () => {
  it('says Nothing indexed yet instead of the fabricated block 0 for an all-pending list', async () => {
    rangesFixture = [range(1, 0, 1000, 'pending'), range(2, 2000, 5000, 'pending')];
    headFixture = 25_000_000;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    expect(await screen.findByText('Nothing indexed yet — start a range')).toBeInTheDocument();
    expect(screen.queryByText(/Indexed through block/)).toBeNull();
  });

  it('still anchors at the walked checkpoint when pending ranges sit alongside', async () => {
    rangesFixture = [range(1, 0, 50000, 'pending'), range(2, 30000, 40000, 'paused', 35123)];
    headFixture = 50000;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    expect(
      await screen.findByText('Indexed through block 35,123 - 14,877 blocks behind head'),
    ).toBeInTheDocument();
  });
});

describe('indexing-rate ETA sampling', () => {
  const forward = { fromBlock: 0n, toBlock: 200_000n, direction: 'forward' as const };
  const backward = { fromBlock: 100_000n, toBlock: 900_000n, direction: 'backward' as const };

  const indexing = (currentBlock: bigint, direction: 'forward' | 'backward' = 'forward') => ({
    status: 'indexing' as const,
    direction,
    currentBlock,
  });

  it('returns null with fewer than two samples', () => {
    expect(estimateRangeEta([], { ...forward, currentBlock: 160_000n })).toBeNull();
    expect(
      estimateRangeEta([{ t: 0, block: 150_000 }], { ...forward, currentBlock: 160_000n }),
    ).toBeNull();
  });

  it('returns null while the observation span is under six seconds', () => {
    const samples = [
      { t: 0, block: 150_000 },
      { t: 5_999, block: 160_000 },
    ];
    expect(estimateRangeEta(samples, { ...forward, currentBlock: 160_000n })).toBeNull();
    expect(
      estimateRangeEta(
        [
          { t: 0, block: 150_000 },
          { t: 6_000, block: 160_000 },
        ],
        { ...forward, currentBlock: 160_000n },
      ),
    ).not.toBeNull();
  });

  it('extrapolates a forward walk from the sampled rate', () => {
    const eta = estimateRangeEta(
      [
        { t: 0, block: 150_000 },
        { t: 10_000, block: 160_000 },
      ],
      { ...forward, currentBlock: 160_000n },
    );
    expect(eta).not.toBeNull();
    expect(eta?.blocksPerSec).toBeCloseTo(1_000, 6);
    expect(eta?.remainingMs).toBeCloseTo(40_000, 6);
  });

  it('extrapolates a backward walk toward fromBlock', () => {
    const eta = estimateRangeEta(
      [
        { t: 0, block: 720_000 },
        { t: 15_000, block: 700_000 },
      ],
      { ...backward, currentBlock: 700_000n },
    );
    expect(eta).not.toBeNull();
    expect(eta?.blocksPerSec).toBeCloseTo(20_000 / 15, 6);
    expect(eta?.remainingMs).toBeCloseTo(450_000, 6);
  });

  it('returns null when the walk has reached (or passed) its target', () => {
    const samples = [
      { t: 0, block: 195_000 },
      { t: 10_000, block: 199_900 },
    ];
    expect(estimateRangeEta(samples, { ...forward, currentBlock: 200_000n })).toBeNull();
    expect(estimateRangeEta(samples, { ...forward, currentBlock: 201_000n })).toBeNull();
  });

  it('returns null for an implausible burst rate (checkpoint jump misread as speed)', () => {
    expect(
      estimateRangeEta(
        [
          { t: 0, block: 0 },
          { t: 6_000, block: 100_000 },
        ],
        { ...forward, currentBlock: 100_000n },
      ),
    ).toBeNull();
  });

  it('returns null when the extrapolated wait exceeds 30 days', () => {
    expect(
      estimateRangeEta(
        [
          { t: 0, block: 0 },
          { t: 10_000, block: 5 },
        ],
        { ...forward, currentBlock: 5n, toBlock: 10_000_000n },
      ),
    ).toBeNull();
  });

  it('voids the rate window across a pause/resume cycle', () => {
    let tracker = recordEtaSample(undefined, indexing(100n), 0);
    tracker = recordEtaSample(tracker, indexing(200n), 4_000);
    tracker = recordEtaSample(tracker, indexing(300n), 8_000);
    expect(estimateRangeEta(tracker.samples, { ...forward, currentBlock: 300n })).not.toBeNull();

    tracker = recordEtaSample(tracker, { ...indexing(300n), status: 'paused' }, 9_000);
    expect(tracker).toEqual({ status: 'paused', samples: [] });

    tracker = recordEtaSample(tracker, indexing(310n), 10_000);
    expect(tracker.samples).toEqual([{ t: 10_000, block: 310 }]);
    expect(estimateRangeEta(tracker.samples, { ...forward, currentBlock: 310n })).toBeNull();
  });

  it('restarts the window when the walk regresses (checkpoint reset)', () => {
    let tracker = recordEtaSample(undefined, indexing(100n), 0);
    tracker = recordEtaSample(tracker, indexing(200n), 6_000);
    expect(tracker.samples).toHaveLength(2);

    tracker = recordEtaSample(tracker, indexing(50n), 9_000);
    expect(tracker.samples).toEqual([{ t: 9_000, block: 50 }]);
    expect(estimateRangeEta(tracker.samples, { ...forward, currentBlock: 50n })).toBeNull();
  });

  it('keeps the window unchanged on a no-news tick', () => {
    let tracker = recordEtaSample(undefined, indexing(100n), 0);
    tracker = recordEtaSample(tracker, indexing(200n), 3_000);
    const stalled = recordEtaSample(tracker, indexing(200n), 6_000);
    expect(stalled).toBe(tracker);
    expect(stalled.samples).toHaveLength(2);
  });
});

describe('indexing-rate ETA rendering', () => {
  it('appends the ETA suffix to the progress line once a rate window forms', async () => {
    vi.useFakeTimers();
    rangesFixture = [range(7, 0, 1_000_000, 'indexing', 100_000)];
    headFixture = 100_000;

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);
    await act(async () => {});

    expect(screen.getByText(/Progress: 10%/)).toBeInTheDocument();
    expect(screen.queryByText(/remaining \(est\.\)/)).toBeNull();

    rangesFixture = [range(7, 0, 1_000_000, 'indexing', 103_000)];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(screen.queryByText(/remaining \(est\.\)/)).toBeNull();

    rangesFixture = [range(7, 0, 1_000_000, 'indexing', 106_000)];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(screen.getByText(/— ~15m remaining \(est\.\)/)).toBeInTheDocument();

    rangesFixture = [range(7, 0, 1_000_000, 'indexing', 109_000)];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(screen.getByText(/— ~15m remaining \(est\.\)/)).toBeInTheDocument();

    rangesFixture = [range(7, 0, 1_000_000, 'paused', 109_000)];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(screen.getByText(/Progress: 11%/)).toBeInTheDocument();
    expect(screen.queryByText(/remaining \(est\.\)/)).toBeNull();
  });
});

describe('failed ranges read', () => {
  it('renders an error state with Retry instead of the empty state, and recovers', async () => {
    mockGet.mockImplementation(async (url: string) => {
      if (url === rangesUrl) throw new Error('Failed query: database is locked');
      if (url === statusUrl) return { latestBlock: 0 };
      return {};
    });

    render(<IndexingRangeManager chainId={CHAIN_ID} contractAddress={ADDRESS} />);

    expect(
      await screen.findByText(/Failed to load indexing ranges/, {}, { timeout: 4_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No indexing ranges configured/)).toBeNull();

    mockGet.mockImplementation(async (url: string) => {
      if (url === rangesUrl) return { ranges: rangesFixture };
      if (url === statusUrl) return { latestBlock: headFixture };
      return {};
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByText(/No indexing ranges configured/, {}, { timeout: 4_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Failed to load indexing ranges/)).toBeNull();
  });
});
