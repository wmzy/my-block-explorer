import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { IndexSourceControl } from '@/views/Address/IndexSourceControl';
import { ApiError } from '@/util/apiError';
import type { IndexSourceListResponse } from '@/services/indexSources';

type QueryMock = {
  data: IndexSourceListResponse | undefined;
  loading: boolean;
  fetching: boolean;
  error: Error | undefined;
  refetch: () => void;
};

const mocks = vi.hoisted(() => ({
  query: null as QueryMock | null,
  addIndexSource:
    vi.fn<
      (
        chainId: number,
        url: string,
        address?: string,
      ) => Promise<{ success: boolean; action?: string }>
    >(),
  removeIndexSource: vi.fn<(chainId: number) => Promise<{ success: boolean }>>(),
}));

vi.mock('@/services/indexSources', () => ({
  useIndexSources: () => mocks.query,
  addIndexSource: mocks.addIndexSource,
  removeIndexSource: mocks.removeIndexSource,
}));

const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

const BLOCKSCOUT = {
  chainId: 1,
  name: 'Blockscout',
  baseUrl: 'https://eth.blockscout.com/api',
  host: 'eth.blockscout.com',
  notes: 'Keyless public Blockscout instance — rate limits apply.',
};
const ROUTESCAN = {
  chainId: 1,
  name: 'Routescan',
  baseUrl: 'https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api',
  host: 'api.routescan.io',
  notes: 'Keyless Routescan free tier (about 2 req/s, 10,000 calls/day).',
};
const POLYGON = {
  chainId: 137,
  name: 'Polygon Blockscout',
  baseUrl: 'https://polygon.blockscout.com/api',
  host: 'polygon.blockscout.com',
  notes: 'Polygon note.',
};

const DB_SOURCE = {
  chainId: 1,
  host: 'eth.blockscout.com',
  baseUrl: 'https://eth.blockscout.com/api',
  origin: 'db' as const,
  updatedAt: '2026-12-24T00:00:00.000Z',
};
const ENV_SOURCE = {
  chainId: 1,
  host: 'api.routescan.io',
  baseUrl: 'https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api',
  origin: 'env' as const,
};

const setQuery = (overrides: Partial<QueryMock> = {}) => {
  mocks.query = {
    data: { sources: [], catalog: [BLOCKSCOUT, ROUTESCAN, POLYGON] },
    loading: false,
    fetching: false,
    error: undefined,
    refetch: vi.fn(),
    ...overrides,
  };
};

const renderControl = () => {
  const onChanged = vi.fn();
  render(<IndexSourceControl chainId={1} address={ADDRESS} onChanged={onChanged} />);
  return { onChanged };
};

const openPanel = () => {
  fireEvent.click(screen.getByTestId('index-source-toggle'));
};

beforeEach(() => {
  vi.clearAllMocks();
  setQuery();
  mocks.addIndexSource.mockResolvedValue({ success: true, action: 'created' });
  mocks.removeIndexSource.mockResolvedValue({ success: true });
});

describe('IndexSourceControl', () => {
  it('reports the RPC heuristic scan when no source is configured', () => {
    renderControl();

    expect(screen.getByText('History source: RPC heuristic scan')).toBeInTheDocument();
    expect(screen.getByTestId('index-source-toggle')).toHaveTextContent('Add index source');
    expect(screen.queryByTestId('index-source-remove')).not.toBeInTheDocument();
    expect(screen.queryByTestId('index-source-panel')).not.toBeInTheDocument();
  });

  it('shows a database-configured source with Change and Remove', () => {
    setQuery({ data: { sources: [DB_SOURCE], catalog: [BLOCKSCOUT] } });
    renderControl();

    expect(
      screen.getByText('Index source: eth.blockscout.com (external indexer)'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('index-source-toggle')).toHaveTextContent('Change');
    expect(screen.getByTestId('index-source-remove')).toBeInTheDocument();
  });

  it('shows an env-configured source as server-managed with no Remove button', () => {
    setQuery({ data: { sources: [ENV_SOURCE], catalog: [ROUTESCAN] } });
    renderControl();

    expect(
      screen.getByText('Index source: api.routescan.io (set by INDEXER_TX_APIS on the server)'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('index-source-remove')).not.toBeInTheDocument();
  });

  it('shows a checking line while the list loads', () => {
    setQuery({ data: undefined, loading: true });
    renderControl();

    expect(screen.getByText('Checking index source…')).toBeInTheDocument();
    expect(screen.queryByTestId('index-source-toggle')).not.toBeInTheDocument();
  });

  it('degrades a failed list query to a quiet note without throwing', () => {
    setQuery({ data: undefined, error: new Error('backend down') });
    renderControl();

    expect(screen.getByText('Index source settings unavailable')).toBeInTheDocument();
    expect(screen.queryByTestId('index-source-toggle')).not.toBeInTheDocument();
    expect(screen.queryByTestId('index-source-remove')).not.toBeInTheDocument();
    expect(screen.queryByTestId('index-source-panel')).not.toBeInTheDocument();
  });

  it('opens the panel with the chain catalog rows, notes and consent copy', () => {
    renderControl();
    openPanel();

    expect(screen.getByTestId('index-source-panel')).toBeInTheDocument();
    const row = screen.getByTestId('index-source-catalog-eth.blockscout.com');
    expect(row).toHaveTextContent('Blockscout — eth.blockscout.com');
    expect(row).toHaveTextContent('Keyless public Blockscout instance — rate limits apply.');
    expect(row).toHaveTextContent(
      'Addresses on this chain will be sent to eth.blockscout.com when an address page loads history.',
    );
    expect(screen.getByTestId('index-source-enable-eth.blockscout.com')).toHaveTextContent(
      'Enable',
    );
    expect(screen.getByTestId('index-source-catalog-api.routescan.io')).toBeInTheDocument();
    expect(
      screen.queryByTestId('index-source-catalog-polygon.blockscout.com'),
    ).not.toBeInTheDocument();
  });

  it('tells the user when the chain has no built-in suggestions', () => {
    setQuery({ data: { sources: [], catalog: [] } });
    renderControl();
    openPanel();

    expect(
      screen.getByText(
        'No built-in suggestions for this chain — enter an Etherscan-compatible endpoint URL below.',
      ),
    ).toBeInTheDocument();
  });

  it('enables a catalog entry through the probe, then refetches, closes and notifies the page', async () => {
    const { onChanged } = renderControl();
    openPanel();

    fireEvent.click(screen.getByTestId('index-source-enable-eth.blockscout.com'));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(mocks.addIndexSource).toHaveBeenCalledWith(1, BLOCKSCOUT.baseUrl, ADDRESS);
    expect(mocks.query?.refetch).toHaveBeenCalled();
    expect(screen.queryByTestId('index-source-panel')).not.toBeInTheDocument();
  });

  it('keeps Test & enable disabled until a URL is entered, then enables it and clears the form', async () => {
    const { onChanged } = renderControl();
    openPanel();

    const addButton = screen.getByTestId('index-source-add');
    expect(addButton).toBeDisabled();
    expect(addButton).toHaveTextContent('Test & enable');

    const input = screen.getByTestId('index-source-url');
    expect(input).toHaveAttribute('placeholder', 'https://explorer.example/api');
    expect(
      screen.getByText(
        'Addresses on this chain will be sent to that host when an address page loads history.',
      ),
    ).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '  https://explorer.example/api  ' } });
    expect(addButton).toBeEnabled();
    fireEvent.click(addButton);

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(mocks.addIndexSource).toHaveBeenCalledWith(1, 'https://explorer.example/api', ADDRESS);
    expect(screen.queryByTestId('index-source-panel')).not.toBeInTheDocument();

    openPanel();
    expect(screen.getByTestId('index-source-url')).toHaveValue('');
  });

  it('shows the probe failure message and leaves the page state alone when adding fails', async () => {
    mocks.addIndexSource.mockRejectedValueOnce(
      new ApiError('Endpoint did not answer the Etherscan-compatible probe', 422),
    );
    const { onChanged } = renderControl();
    openPanel();
    fireEvent.change(screen.getByTestId('index-source-url'), {
      target: { value: 'https://explorer.example/api' },
    });
    fireEvent.click(screen.getByTestId('index-source-add'));

    expect(await screen.findByTestId('index-source-error')).toHaveTextContent(
      'Endpoint did not answer the Etherscan-compatible probe',
    );
    expect(onChanged).not.toHaveBeenCalled();
    expect(mocks.query?.refetch).not.toHaveBeenCalled();
    expect(screen.getByTestId('index-source-panel')).toBeInTheDocument();
  });

  it('falls back to "unknown error" when the failure carries no message', async () => {
    mocks.addIndexSource.mockRejectedValueOnce(new Error(''));
    const { onChanged } = renderControl();
    openPanel();
    fireEvent.change(screen.getByTestId('index-source-url'), {
      target: { value: 'https://explorer.example/api' },
    });
    fireEvent.click(screen.getByTestId('index-source-add'));

    expect(await screen.findByTestId('index-source-error')).toHaveTextContent('unknown error');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('removes a database-configured source and notifies the page', async () => {
    setQuery({ data: { sources: [DB_SOURCE], catalog: [BLOCKSCOUT] } });
    const { onChanged } = renderControl();

    fireEvent.click(screen.getByTestId('index-source-remove'));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(mocks.removeIndexSource).toHaveBeenCalledWith(1);
    expect(mocks.query?.refetch).toHaveBeenCalled();
  });

  it('shows an inline error when Remove fails and does not notify the page', async () => {
    mocks.removeIndexSource.mockRejectedValueOnce(new ApiError('HTTP 500', 500));
    setQuery({ data: { sources: [DB_SOURCE], catalog: [BLOCKSCOUT] } });
    const { onChanged } = renderControl();

    fireEvent.click(screen.getByTestId('index-source-remove'));

    expect(await screen.findByTestId('index-source-error')).toHaveTextContent('HTTP 500');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('shows Testing endpoint… and disables the controls while the probe is in flight', async () => {
    let resolveAdd: (value: { success: boolean }) => void = () => undefined;
    mocks.addIndexSource.mockReturnValueOnce(
      new Promise(resolve => {
        resolveAdd = resolve;
      }),
    );
    const { onChanged } = renderControl();
    openPanel();
    fireEvent.change(screen.getByTestId('index-source-url'), {
      target: { value: 'https://explorer.example/api' },
    });
    fireEvent.click(screen.getByTestId('index-source-add'));

    expect(await screen.findByText('Testing endpoint…')).toBeInTheDocument();
    expect(screen.getByTestId('index-source-add')).toBeDisabled();
    expect(screen.getByTestId('index-source-toggle')).toBeDisabled();
    expect(screen.getByTestId('index-source-enable-eth.blockscout.com')).toBeDisabled();
    expect(screen.getByTestId('index-source-url')).toBeDisabled();

    await waitFor(() => {
      resolveAdd({ success: true });
      expect(onChanged).toHaveBeenCalledTimes(1);
    });
  });

  it('shows Removing… and disables the controls while the removal is in flight', async () => {
    let resolveRemove: (value: { success: boolean }) => void = () => undefined;
    mocks.removeIndexSource.mockReturnValueOnce(
      new Promise(resolve => {
        resolveRemove = resolve;
      }),
    );
    setQuery({ data: { sources: [DB_SOURCE], catalog: [BLOCKSCOUT] } });
    const { onChanged } = renderControl();

    fireEvent.click(screen.getByTestId('index-source-remove'));

    expect(await screen.findByText('Removing…')).toBeInTheDocument();
    expect(screen.getByTestId('index-source-remove')).toBeDisabled();
    expect(screen.getByTestId('index-source-toggle')).toBeDisabled();

    await waitFor(() => {
      resolveRemove({ success: true });
      expect(onChanged).toHaveBeenCalledTimes(1);
    });
  });
});
