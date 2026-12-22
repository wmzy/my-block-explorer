import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { Hex } from 'viem';
import '@testing-library/jest-dom';
import './helpers/txDetail/serviceMocks';
import './helpers/copyableHashMock';
import './helpers/topNavigationMock';
import { createTxDetailChainsMock } from './helpers/txDetail/chainsMock';
import {
  RECIPIENT,
  SENDER,
  TOKEN,
  TX_HASH,
  errorStringPayload,
  hookResult,
} from './helpers/txDetail/fixtures';
import { renderTransactionDetail } from './helpers/txDetail/renderTransactionDetail';

import { useContractSource } from '@/services/contracts';
import { useTransactionByHash } from '@/services/chainRpc';
import { useFinalityHeads } from '@/services/blocks';
import { useLatestBlocksFeed } from '@/services/homeFeed';
import { createRpcClient } from '@/util/realTimeData';

vi.mock('@/services/blocks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/blocks')>();
  return {
    ...actual,
    useFinalityHeads: vi.fn(),
  };
});

vi.mock('@/services/homeFeed', () => ({
  useLatestBlocksFeed: vi.fn(),
}));

vi.mock('@/config/chains', () => createTxDetailChainsMock());

const makeTx = (overrides: Record<string, unknown> = {}) =>
  ({
    hash: TX_HASH,
    blockNumber: '1000000',
    transactionIndex: 3,
    fromAddress: SENDER,
    toAddress: RECIPIENT,
    value: '0',
    gasLimit: '21000',
    gasUsed: '21000',
    gasPrice: '20000000000',
    nonce: 7,
    type: 2,
    status: 1,
    inputData: '0x',
    logs: [],
    ...overrides,
  }) as never;

const mockHeads = (heads: Record<string, number> | undefined) => {
  vi.mocked(useFinalityHeads).mockReturnValue({ data: heads } as never);
};

const mockHead = (latestBlockNumber: bigint | undefined) => {
  vi.mocked(useLatestBlocksFeed).mockReturnValue({
    data: latestBlockNumber === undefined ? undefined : { latestBlockNumber },
  } as never);
};

const renderDetail = () => renderTransactionDetail(undefined, { txListRoute: true });

const mockFailedTokenCall = () =>
  vi.mocked(useTransactionByHash).mockReturnValue(
    hookResult(
      makeTx({
        status: 0,
        toAddress: TOKEN,
        inputData:
          '0xa9059cbb000000000000000000000000222222222222222222222222222222222222222200000000000000000000000000000000000000000000000000000000000f4240',
      }),
    ),
  );

const rowOf = async (label: string): Promise<HTMLElement> => {
  const labelEl = await screen.findByText(label);
  const row = labelEl.closest('div');
  expect(row).not.toBeNull();
  return row as HTMLElement;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx()));
  vi.mocked(useContractSource).mockReturnValue(hookResult(undefined));
  mockHeads(undefined);
  mockHead(undefined);
});

describe('TransactionDetail confirmations row', () => {
  it('shows the head-minus-block count with locale formatting and no badge on a tag-less chain', async () => {
    mockHeads({});
    mockHead(2000001n);

    renderDetail();

    const row = await rowOf('Confirmations');
    expect(within(row).getByText('1,000,001')).toBeInTheDocument();
    expect(within(row).queryByText('Safe')).not.toBeInTheDocument();
    expect(within(row).queryByText('Finalized')).not.toBeInTheDocument();
  });

  it('labels the row Finalized when the tx block is at or below the finalized head', async () => {
    mockHeads({ safe: 1000005, finalized: 1000000 });
    mockHead(1000010n);

    renderDetail();

    const row = await rowOf('Confirmations');
    expect(within(row).getByText('10')).toBeInTheDocument();
    expect(within(row).getByText('Finalized')).toBeInTheDocument();
    expect(within(row).queryByText('Safe')).not.toBeInTheDocument();
  });

  it('labels the row Safe strictly between the finalized and safe heads', async () => {
    mockHeads({ safe: 1000000, finalized: 999999 });
    mockHead(1000003n);

    renderDetail();

    const row = await rowOf('Confirmations');
    expect(within(row).getByText('3')).toBeInTheDocument();
    expect(within(row).getByText('Safe')).toBeInTheDocument();
    expect(within(row).queryByText('Finalized')).not.toBeInTheDocument();
  });

  it('keeps an honest placeholder while the head is unknown — never a fabricated 0', async () => {
    renderDetail();

    const row = await rowOf('Confirmations');
    expect(within(row).getByText('…')).toBeInTheDocument();
    expect(within(row).queryByText('0')).not.toBeInTheDocument();
  });

  it('reports Unknown instead of a negative count when the block sits above the head', async () => {
    mockHead(999999n);

    renderDetail();

    const row = await rowOf('Confirmations');
    expect(within(row).getByText('Unknown')).toBeInTheDocument();
    const unknown = within(row).getByText('Unknown');
    expect(unknown).toHaveAttribute(
      'title',
      'Transaction block is above the current chain head (likely reorged out)',
    );
  });

  it('renders no confirmations row for a pending transaction', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({ blockNumber: null, transactionIndex: null, status: -1, gasUsed: undefined }),
      ),
    );

    renderDetail();

    expect((await screen.findAllByRole('heading', { name: 'Transaction Details' })).length).toBe(2);
    expect(screen.queryByText('Confirmations')).not.toBeInTheDocument();
  });

  it('shows the confirmations row for failed transactions too, beside the revert card caveat', async () => {
    mockFailedTokenCall();
    mockHeads({});
    mockHead(1000004n);
    const inner = Object.assign(new Error('RPC error'), {
      data: errorStringPayload('Insufficient balance') as Hex,
    });
    vi.mocked(createRpcClient).mockResolvedValue({
      call: vi.fn().mockRejectedValue(new Error('execution reverted', { cause: inner })),
    } as never);

    renderDetail();

    const row = await rowOf('Confirmations');
    expect(within(row).getByText('4')).toBeInTheDocument();
    expect(await screen.findByText('Insufficient balance')).toBeInTheDocument();
    expect(screen.getByText(/Replayed against end-of-block state/)).toBeInTheDocument();
    expect(
      screen.getByText(/transactions earlier in the same block may alter the result/),
    ).toBeInTheDocument();
  });

  it('keeps the end-of-block caveat on the unavailable revert state as well', async () => {
    mockFailedTokenCall();
    mockHeads({});
    mockHead(1000002n);
    vi.mocked(createRpcClient).mockResolvedValue({
      call: vi.fn().mockResolvedValue('0x'),
    } as never);

    renderDetail();

    expect(await screen.findByText(/Reason unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Replayed against end-of-block state/)).toBeInTheDocument();
  });
});
