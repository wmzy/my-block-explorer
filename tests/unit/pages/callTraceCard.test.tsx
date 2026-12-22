import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';

import { CallTraceCard } from '@/views/Transactions/CallTrace';
import { createRpcClient } from '@/util/realTimeData';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

const TX_HASH = `0x${'ab'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x2222222222222222222222222222222222222222';
const READER = '0x4444444444444444444444444444444444444444';

const traceFixture = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  value: '0xde0b6b3a7640000',
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: `0xa9059cbb${'00'.repeat(64)}`,
  output: '0x',
  calls: [
    {
      type: 'STATICCALL',
      from: TARGET,
      to: READER,
      gas: '0x1d4c0',
      gasUsed: '0x5208',
      input: '0x18160ddd',
      output: `0x${'00'.repeat(31)}01`,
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

const Blank = () => null;
const routes = createRoutes([
  { path: '/chain/:chainId/address/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/tx/:txHash', component: () => Promise.resolve(Blank) },
]);

const requestMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();

const renderCard = (props: { txGasUsed?: string | null } = {}) =>
  render(
    <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
      <CallTraceCard chainId={1} txHash={TX_HASH} txGasUsed={props.txGasUsed ?? '100000'} />
    </MemoryRouter>,
  );

const expand = () => fireEvent.click(screen.getByTestId('call-trace-header'));

describe('CallTraceCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createRpcClient).mockResolvedValue({ request: requestMock } as never);
  });

  it('fetches lazily on first expand and renders the traced call tree', async () => {
    requestMock.mockResolvedValue(traceFixture());
    renderCard();

    expect(vi.mocked(createRpcClient)).not.toHaveBeenCalled();
    expect(requestMock).not.toHaveBeenCalled();
    expect(screen.queryByText('STATICCALL')).not.toBeInTheDocument();

    expand();

    expect(vi.mocked(createRpcClient)).toHaveBeenCalledWith(1);

    expect(await screen.findByText('STATICCALL')).toBeVisible();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_HASH, { tracer: 'callTracer' }],
    });
    expect(screen.getAllByText('CALL')).toHaveLength(2);
    expect(screen.getByRole('link', { name: '0x222222…222222' })).toHaveAttribute(
      'href',
      `/chain/1/address/${TARGET}`,
    );
    expect(screen.getByRole('link', { name: '0x444444…444444' })).toHaveAttribute(
      'href',
      `/chain/1/address/${READER}`,
    );
    expect(screen.getByText('1.0000 ETH')).toBeVisible();
    expect(screen.getByText('0xa9059cbb')).toBeVisible();
    expect(screen.getByText('gas 100,000 · 100.0%')).toBeVisible();
    expect(screen.getByText('gas 21,000 · 21.0%')).toBeVisible();

    expect(screen.getByText('3 calls · depth 2 · 1 failed')).toBeVisible();

    expect(screen.getByText('error: execution reverted')).toBeVisible();
    expect(screen.getByText('revert: INSUFFICIENT_ALLOWANCE')).toBeVisible();
  });

  it('collapses to the header and re-expands to the settled trace without refetching', async () => {
    requestMock.mockResolvedValue(traceFixture());
    renderCard();

    expand();
    expect(await screen.findByText('STATICCALL')).toBeVisible();

    expand();
    expect(screen.queryByText('STATICCALL')).not.toBeInTheDocument();

    expand();
    expect(await screen.findByText('STATICCALL')).toBeVisible();
    expect(requestMock).toHaveBeenCalledTimes(1);
  });

  it('renders the honest not-supported info state for endpoints without tracing', async () => {
    requestMock.mockRejectedValueOnce(
      Object.assign(
        new Error('the method debug_traceTransaction does not exist/is not available'),
        {
          code: -32601,
        },
      ),
    );
    renderCard();

    expand();

    const info = await screen.findByTestId('call-trace-unsupported');
    expect(info).toHaveTextContent('Call trace not supported by this RPC');
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('degrades other failures to an error state whose Retry refetches', async () => {
    requestMock.mockRejectedValueOnce(new Error('gateway timeout'));
    renderCard();

    expand();
    expect(await screen.findByText('Failed to fetch the call trace from this RPC.')).toBeVisible();
    expect(screen.queryByTestId('call-trace-unsupported')).not.toBeInTheDocument();

    requestMock.mockResolvedValueOnce(traceFixture());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('STATICCALL')).toBeVisible();
    expect(requestMock).toHaveBeenCalledTimes(2);
  });

  it('reports frameless trace results as "No calls recorded"', async () => {
    requestMock.mockResolvedValueOnce(null);
    renderCard();

    expand();

    expect(await screen.findByTestId('call-trace-empty')).toHaveTextContent('No calls recorded.');
    expect(screen.queryByText('CALL')).not.toBeInTheDocument();
  });

  it('resets to idle when the tx hash changes (the tx route reuses this card)', async () => {
    const TX_B = `0x${'cd'.repeat(32)}`;
    requestMock.mockResolvedValue(traceFixture());
    const { rerender } = renderCard();

    expand();
    expect(await screen.findByText('STATICCALL')).toBeVisible();
    expect(screen.getByTestId('call-trace-header')).toHaveAttribute('aria-expanded', 'true');

    rerender(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
        <CallTraceCard chainId={1} txHash={TX_B} txGasUsed="100000" />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('call-trace-header')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('STATICCALL')).not.toBeInTheDocument();
    expect(screen.queryByText('3 calls · depth 2 · 1 failed')).not.toBeInTheDocument();

    expand();
    expect(await screen.findByText('STATICCALL')).toBeVisible();
    expect(requestMock).toHaveBeenLastCalledWith({
      method: 'debug_traceTransaction',
      params: [TX_B, { tracer: 'callTracer' }],
    });
  });
});
