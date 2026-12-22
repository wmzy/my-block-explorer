import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';

import InternalTxnsSection from '@/views/Blocks/InternalTxnsSection';
import { createRpcClient } from '@/util/realTimeData';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

const BLOCK_HASH = `0x${'cd'.repeat(32)}`;
const TX_A = `0x${'aa'.repeat(32)}`;
const TX_B = `0x${'bb'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x2222222222222222222222222222222222222222';
const READER = '0x4444444444444444444444444444444444444444';

const traceWithPayoutAndRevert = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  value: '0x0',
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: '0x',
  calls: [
    {
      type: 'CALL',
      from: TARGET,
      to: READER,
      value: '0x6f05b59d3b20000',
      gas: '0x5208',
      gasUsed: '0x5208',
      input: '0x',
      calls: [
        {
          type: 'CALL',
          from: READER,
          to: '0x5555555555555555555555555555555555555555',
          gas: '0x5208',
          gasUsed: '0x2b46',
          input: '0x',
          error: 'execution reverted',
          revertReason: 'INSUFFICIENT_ALLOWANCE',
        },
      ],
    },
  ],
});

const traceWithZeroValueDelegatecall = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  value: '0x0',
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: '0x',
  calls: [
    {
      type: 'DELEGATECALL',
      from: TARGET,
      to: READER,
      gas: '0x2e248',
      gasUsed: '0x2b46',
      input: `0xa9059cbb${'00'.repeat(64)}`,
    },
  ],
});

const plainTransferTrace = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  value: '0xde0b6b3a7640000',
  gas: '0x5208',
  gasUsed: '0x5208',
  input: '0x',
});

const Blank = () => null;
const routes = createRoutes([
  { path: '/chain/:chainId/address/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/tx/:txHash', component: () => Promise.resolve(Blank) },
]);

const requestMock = vi.fn<(args: { method: string; params: unknown[] }) => Promise<unknown>>();

const blockWithTxs = (hashes: string[]) => ({
  number: '0x1',
  hash: BLOCK_HASH,
  transactions: hashes.map(hash => ({ hash })),
});

const renderSection = (props: { transactionCount?: number } = {}) =>
  render(
    <MemoryRouter routes={routes} initialEntries={['/chain/1/block/18000001']}>
      <InternalTxnsSection
        chainId={1}
        blockHash={BLOCK_HASH}
        transactionCount={props.transactionCount ?? 2}
      />
    </MemoryRouter>,
  );

const expand = () => fireEvent.click(screen.getByTestId('block-internal-txns-header'));

const mockHappySweep = () => {
  requestMock.mockImplementation(({ method, params }) => {
    if (method === 'eth_getBlockByHash') {
      return Promise.resolve(blockWithTxs([TX_A, TX_B]));
    }
    return Promise.resolve(
      params[0] === TX_A ? traceWithPayoutAndRevert() : traceWithZeroValueDelegatecall(),
    );
  });
};

describe('InternalTxnsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createRpcClient).mockResolvedValue({ request: requestMock } as never);
  });

  it('sweeps lazily on first expand and renders per-tx grouped internal calls', async () => {
    mockHappySweep();
    renderSection();

    expect(vi.mocked(createRpcClient)).not.toHaveBeenCalled();
    expect(requestMock).not.toHaveBeenCalled();

    expand();

    expect(await screen.findByTestId('block-internal-txns-summary')).toBeInTheDocument();
    expect(requestMock).toHaveBeenCalledWith({
      method: 'eth_getBlockByHash',
      params: [BLOCK_HASH, true],
    });

    expect(requestMock).toHaveBeenCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_A, { tracer: 'callTracer' }],
    });
    expect(requestMock).toHaveBeenCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_B, { tracer: 'callTracer' }],
    });

    expect(screen.getByTestId('block-internal-txns-scope')).toHaveTextContent(
      'traced on demand from this node\'s debug API — internal calls only, not indexer data',
    );

    expect(screen.getByTestId('block-internal-txns-summary')).toHaveTextContent(
      '3 internal calls across 2 traced transactions',
    );
    expect(screen.queryByTestId('block-internal-txns-cap')).not.toBeInTheDocument();

    const groups = screen.getAllByTestId('block-internal-txns-group');
    expect(groups).toHaveLength(2);
    expect(
      screen.getByRole('link', { name: `0x${'a'.repeat(8)}...${'a'.repeat(8)}` }),
    ).toHaveAttribute('href', `/chain/1/tx/${TX_A}`);

    expect(screen.getByText('0.5000 ETH')).toBeVisible();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.getByText('0xa9059cbb')).toBeVisible();
    expect(screen.getAllByRole('columnheader', { name: 'Depth' })).toHaveLength(2);
    expect(screen.getByText('error: execution reverted')).toBeVisible();
    expect(screen.getByText('revert: INSUFFICIENT_ALLOWANCE')).toBeVisible();
  });

  it('re-expands to the settled sweep without refetching', async () => {
    mockHappySweep();
    renderSection();

    expand();
    expect(await screen.findByTestId('block-internal-txns-summary')).toBeInTheDocument();
    const callsAfterSweep = requestMock.mock.calls.length;

    expand();
    expect(screen.queryByTestId('block-internal-txns-summary')).not.toBeInTheDocument();

    expand();
    expect(await screen.findByTestId('block-internal-txns-summary')).toBeInTheDocument();
    expect(requestMock.mock.calls.length).toBe(callsAfterSweep);
  });

  it('renders the zero-tx empty state WITHOUT tracing', () => {
    requestMock.mockResolvedValue(blockWithTxs([]));
    renderSection({ transactionCount: 0 });

    expand();

    expect(screen.getByTestId('block-internal-txns-zero')).toHaveTextContent(
      'This block contains no transactions',
    );
    expect(screen.getByTestId('block-internal-txns-scope')).toBeInTheDocument();
    expect(vi.mocked(createRpcClient)).not.toHaveBeenCalled();
    expect(requestMock).not.toHaveBeenCalled();
  });

  it('renders the honest not-supported state (with retry) when the RPC lacks debug_*', async () => {
    requestMock.mockImplementation(({ method }) => {
      if (method === 'eth_getBlockByHash') return Promise.resolve(blockWithTxs([TX_A, TX_B]));
      return Promise.reject(
        Object.assign(
          new Error('the method debug_traceTransaction does not exist/is not available'),
          { code: -32601 },
        ),
      );
    });
    renderSection();

    expand();

    const unsupported = await screen.findByTestId('block-internal-txns-unsupported');
    expect(unsupported).toHaveTextContent(
      'Internal transaction tracing is not supported by this RPC',
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByTestId('block-internal-txns-summary')).not.toBeInTheDocument();

    mockHappySweep();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('block-internal-txns-summary')).toBeInTheDocument();
  });

  it('degrades a tx-list fetch failure to an error state whose Retry refetches', async () => {
    requestMock.mockImplementation(({ method }) => {
      if (method === 'eth_getBlockByHash') {
        return Promise.reject(new Error('Request failed: gateway timeout'));
      }
      return Promise.resolve(plainTransferTrace());
    });
    renderSection();

    expand();

    expect(
      await screen.findByText('Failed to fetch this block\'s transactions from the RPC.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('block-internal-txns-unsupported')).not.toBeInTheDocument();

    mockHappySweep();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('block-internal-txns-summary')).toBeInTheDocument();
    expect(requestMock).toHaveBeenCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_A, { tracer: 'callTracer' }],
    });
  });

  it('lists per-tx trace failures collapsed and keeps the settled groups', async () => {
    requestMock.mockImplementation(({ method, params }) => {
      if (method === 'eth_getBlockByHash') return Promise.resolve(blockWithTxs([TX_A, TX_B]));
      if (params[0] === TX_A) return Promise.resolve(traceWithPayoutAndRevert());
      return Promise.reject(new Error('Request failed: gateway timeout'));
    });
    renderSection();

    expand();

    const summary = await screen.findByTestId('block-internal-txns-summary');
    expect(summary).toHaveTextContent('2 internal calls across 1 traced transaction');
    expect(screen.getAllByTestId('block-internal-txns-group')).toHaveLength(1);

    expect(screen.getByText('1 trace failure')).toBeInTheDocument();
    expect(screen.getByText(/Request failed: gateway timeout/)).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: /1 trace failure/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    mockHappySweep();
    const callsBefore = requestMock.mock.calls.filter(
      call => call[0].method === 'debug_traceTransaction',
    ).length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry failed traces' }));
    const resweepSummary = await screen.findByTestId('block-internal-txns-summary');
    expect(resweepSummary).toHaveTextContent('3 internal calls across 2 traced transactions');
    expect(
      requestMock.mock.calls.filter(call => call[0].method === 'debug_traceTransaction').length,
    ).toBe(callsBefore + 2);
  });

  it('traces at most 50 transactions and discloses the cut', async () => {
    const hashes = Array.from({ length: 60 }, (_, i) => `0x${String(i).padStart(64, '0')}`);
    requestMock.mockImplementation(({ method }) => {
      if (method === 'eth_getBlockByHash') return Promise.resolve(blockWithTxs(hashes));
      return Promise.resolve(traceWithPayoutAndRevert());
    });
    renderSection({ transactionCount: 60 });

    expand();

    const summary = await screen.findByTestId('block-internal-txns-summary');
    const debugCalls = requestMock.mock.calls.filter(
      call => call[0].method === 'debug_traceTransaction',
    );
    expect(debugCalls).toHaveLength(50);
    expect(summary).toHaveTextContent('100 internal calls across 50 traced transactions');

    expect(screen.getByTestId('block-internal-txns-cap')).toHaveTextContent(
      'first 50 of 60 transactions traced',
    );
  });

  it('never runs more than 4 traces in parallel', async () => {
    const hashes = Array.from({ length: 9 }, (_, i) => `0x${String(i).padStart(64, '0')}`);
    let active = 0;
    let peak = 0;
    requestMock.mockImplementation(async ({ method }) => {
      if (method === 'eth_getBlockByHash') return Promise.resolve(blockWithTxs(hashes));
      peak = Math.max(peak, (active += 1));
      await Promise.resolve();
      active -= 1;
      return plainTransferTrace();
    });
    renderSection({ transactionCount: 9 });

    expand();

    await screen.findByTestId('block-internal-txns-summary');
    const debugCalls = requestMock.mock.calls.filter(
      call => call[0].method === 'debug_traceTransaction',
    );
    expect(debugCalls).toHaveLength(9);
    expect(peak).toBeLessThanOrEqual(4);
  });

  it('resets when the block changes (the block route reuses this section)', async () => {
    const BLOCK_B = `0x${'ef'.repeat(32)}`;
    mockHappySweep();
    const { rerender } = renderSection();

    expand();
    expect(await screen.findByTestId('block-internal-txns-summary')).toBeInTheDocument();
    expect(screen.getByTestId('block-internal-txns-header')).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    rerender(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/block/18000001']}>
        <InternalTxnsSection chainId={1} blockHash={BLOCK_B} transactionCount={2} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('block-internal-txns-header')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByTestId('block-internal-txns-summary')).not.toBeInTheDocument();

    requestMock.mockImplementation(({ method }) => {
      if (method === 'eth_getBlockByHash') return Promise.resolve(blockWithTxs([TX_A, TX_B]));
      return Promise.resolve(plainTransferTrace());
    });
    expand();
    expect(await screen.findByTestId('block-internal-txns-summary')).toBeInTheDocument();
    expect(requestMock).toHaveBeenCalledWith({
      method: 'eth_getBlockByHash',
      params: [BLOCK_B, true],
    });
  });
});
