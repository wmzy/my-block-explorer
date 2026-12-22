import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { renderAtRoutes } from './helpers/renderAtRoutes';
import { mockUseFinalityHeads } from './helpers/finalityHeadsMock';
import './helpers/copyableHashMock';
import './helpers/topNavigationMock';
import BlockDetail from '@/views/Blocks/Detail';

vi.mock('@/config/chains', async () =>
  (await import('./helpers/chainsConfigMock')).createChainsConfigMock(
    [
      { id: 1, name: 'Ethereum' },
      { id: 137, name: 'Polygon', symbol: 'POL' },
    ],
    {
      getChainType: () => 'mainnet',
      getChainSymbol: (chainId: number) => (chainId === 137 ? 'POL' : 'ETH'),
      getNativeDecimals: () => 18,
    },
  ),
);

vi.mock('@/util/format', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/format')>();
  return { ...actual, formatRelativeTime: () => '2 min ago' };
});

type BlockHookResult = {
  data?: {
    number: string;
    hash: string;
    parentHash: string;
    timestamp: string;
    miner: string;
    gasUsed: string;
    gasLimit: string;
    transactionCount: number;
    sizeBytes?: number;
  };
  loading: boolean;
  error?: Error;
  refetch?: () => void | Promise<unknown>;
};

const { mockUseBlockByNumber } = vi.hoisted(() => ({
  mockUseBlockByNumber: vi.fn<(...args: unknown[]) => BlockHookResult>(),
}));

vi.mock('@/services/chainRpc', () => ({
  useBlockByNumber: (...args: unknown[]) => mockUseBlockByNumber(...args),
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

const makeBlock = (timestamp: string) => ({
  number: '15537394',
  hash: '0xhash15537394',
  parentHash: '0xparent15537394',
  timestamp,
  miner: '0x1234567890abcdef1234567890abcdef12345678',
  gasUsed: '29983006',
  gasLimit: '30000000',
  transactionCount: 0,
  sizeBytes: 45_678,
});

const BlocksListStub = () => <div data-testid="blocks-list" />;

const renderBlockDetail = (path: string) =>
  renderAtRoutes(path, [
    { path: '/chain/:chainId/block/:blockNumber', component: () => BlockDetail },
    { path: '/chain/:chainId/blocks', component: () => BlocksListStub },
  ]);

describe('BlockDetail Slot / Epoch row', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseBlockByNumber.mockReturnValue({
      data: undefined,
      loading: false,
      error: undefined,
    });
    mockUseFinalityHeads.mockReturnValue({ data: undefined });
  });

  it('renders the derived slot/epoch with the timestamp caveat for a mapped chain', async () => {
    mockUseBlockByNumber.mockReturnValue({
      data: makeBlock('2022-09-15T06:42:59.000Z'),
      loading: false,
      error: undefined,
    });
    renderBlockDetail('/chain/1/block/15537394');

    expect(await screen.findByText('Block Details')).toBeInTheDocument();
    expect(screen.getByText('Slot / Epoch')).toBeInTheDocument();
    expect(screen.getByText('4,700,013 · epoch 146,875')).toBeInTheDocument();
    expect(
      screen.getByTitle('Derived from the block timestamp — may be off by one slot'),
    ).toBeInTheDocument();
  });

  it('omits the row entirely for a supported chain without a known schedule', async () => {
    mockUseBlockByNumber.mockReturnValue({
      data: makeBlock('2022-09-15T06:42:59.000Z'),
      loading: false,
      error: undefined,
    });
    renderBlockDetail('/chain/137/block/15537394');

    expect(await screen.findByText('Block Details')).toBeInTheDocument();
    expect(screen.getByText('15,537,394')).toBeInTheDocument();
    expect(screen.queryByText('Slot / Epoch')).not.toBeInTheDocument();
  });

  it('omits the row for a mainnet block whose timestamp predates genesis', async () => {
    mockUseBlockByNumber.mockReturnValue({
      data: makeBlock('2020-12-01T12:00:22.000Z'),
      loading: false,
      error: undefined,
    });
    renderBlockDetail('/chain/1/block/1');

    expect(await screen.findByText('Block Details')).toBeInTheDocument();
    expect(screen.queryByText('Slot / Epoch')).not.toBeInTheDocument();
  });
});
