import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';
import {
  encodeAbiParameters,
  encodeErrorResult,
  encodeFunctionData,
  parseAbi,
  toFunctionSelector,
} from 'viem';

import { CallTraceCard } from '@/views/Transactions/CallTrace';
import { resolveTraceAbis } from '@/views/Transactions/traceAbi';
import { createRpcClient } from '@/util/realTimeData';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));
vi.mock('@/views/Transactions/traceAbi', () => ({
  resolveTraceAbis: vi.fn(),
  TRACE_ABI_BUDGET_MS: 10_000,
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

const TARGET_LOWER = TARGET.toLowerCase();
const READER_LOWER = READER.toLowerCase();

const tokenAbi = parseAbi([
  'function transfer(address to, uint256 amount) returns (bool ok)',
  'function balanceOf(address account) returns (uint256)',
]);
const forwardAbi = parseAbi(['function forward(bytes data) returns (bytes result)']);
const collisionAbiA = parseAbi(['function f119432(address to, uint256 amount)']);
const collisionAbiB = parseAbi(['function g17400(uint256 id, bytes data)']);

const transferInput = encodeFunctionData({
  abi: tokenAbi,
  functionName: 'transfer',
  args: [SENDER, 1000n],
});
const forwardInput = encodeFunctionData({
  abi: forwardAbi,
  functionName: 'forward',
  args: [transferInput],
});
const okOutput = encodeAbiParameters([{ type: 'bool' }], [true]);
const forwardOutput = encodeAbiParameters([{ type: 'bytes' }], [okOutput]);

const decodedFixture = () => ({
  type: 'CALL',
  from: SENDER,
  to: TARGET,
  gas: '0x8ac6f0',
  gasUsed: '0x186a0',
  input: forwardInput,
  output: forwardOutput,
  calls: [
    {
      type: 'CALL',
      from: TARGET,
      to: READER,
      gas: '0x5208',
      gasUsed: '0x2b46',
      input: transferInput,
      output: okOutput,
    },
  ],
});

const abiCallback = () => {
  const onResolved = vi.mocked(resolveTraceAbis).mock.calls[0]?.[2]?.onResolved;
  if (onResolved === undefined) throw new Error('resolveTraceAbis was not called with onResolved');
  return onResolved;
};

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
    vi.mocked(resolveTraceAbis).mockResolvedValue({ resolved: new Map(), timedOut: [] });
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

  it('decodes frame calls, nested bytes args and return values once ABIs resolve', async () => {
    requestMock.mockResolvedValue(decodedFixture());
    renderCard();
    expand();
    expect(await screen.findByText('2 calls · depth 1')).toBeVisible();

    expect(vi.mocked(resolveTraceAbis).mock.calls[0]?.slice(0, 2)).toEqual([
      1,
      [
        { address: TARGET_LOWER, selectors: [toFunctionSelector(forwardAbi[0])] },
        { address: READER_LOWER, selectors: [toFunctionSelector(tokenAbi[0])] },
      ],
    ]);
    const onResolved = abiCallback();
    act(() => {
      onResolved(TARGET_LOWER, [{ abi: forwardAbi, kind: 'verified', label: 'full match' }]);
      onResolved(READER_LOWER, [{ abi: tokenAbi, kind: 'verified', label: 'full match' }]);
    });

    const calls = screen.getAllByTestId('trace-decoded-call');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toHaveTextContent(
      'forward(data: 0xa9059cbb…000003e8 → call #0) → returns result: 0x00000000…00000001',
    );
    expect(calls[1]).toHaveTextContent(
      'transfer(to: 0x111111…111111, amount: 1000) → returns ok: true',
    );
    expect(within(calls[0]).getByText('0xa9059cbb…000003e8')).toHaveAttribute(
      'title',
      transferInput,
    );
    expect(screen.getByTestId('trace-nested-ref')).toHaveTextContent('→ call #0');
    expect(screen.getByTestId('trace-nested-ref')).toHaveAttribute('title', transferInput);
    expect(screen.queryByTestId('trace-abi-chip')).not.toBeInTheDocument();
    expect(screen.getByText(toFunctionSelector(forwardAbi[0]))).toBeVisible();
  });

  it.each([
    ['implementation', 'implementation 0x444444…444444'],
    ['custom', 'custom ABI'],
  ] as const)('labels a %s candidate with its source chip', async (kind, label) => {
    requestMock.mockResolvedValue({
      type: 'CALL',
      from: SENDER,
      to: TARGET,
      gas: '0x5208',
      gasUsed: '0x5208',
      input: transferInput,
      output: okOutput,
    });
    renderCard();
    expand();
    expect(await screen.findByText('1 calls · depth 0')).toBeVisible();

    act(() => {
      abiCallback()(TARGET_LOWER, [{ abi: tokenAbi, kind, label }]);
    });

    expect(screen.getByTestId('trace-decoded-call')).toHaveTextContent(
      `transfer(to: 0x111111…111111, amount: 1000)${label} → returns ok: true`,
    );
    expect(screen.getByTestId('trace-abi-chip')).toHaveTextContent(label);
  });

  it('shows every matching decoding side by side when selectors collide', async () => {
    const collisionInput = encodeFunctionData({
      abi: collisionAbiB,
      functionName: 'g17400',
      args: [7n, transferInput],
    });
    requestMock.mockResolvedValue({
      type: 'CALL',
      from: SENDER,
      to: TARGET,
      gas: '0x5208',
      gasUsed: '0x5208',
      input: collisionInput,
      output: '0x',
      calls: [
        {
          type: 'CALL',
          from: TARGET,
          to: READER,
          gas: '0x5208',
          gasUsed: '0x5208',
          input: transferInput,
          output: okOutput,
        },
      ],
    });
    renderCard();
    expand();
    expect(await screen.findByText('2 calls · depth 1')).toBeVisible();

    act(() => {
      const onResolved = abiCallback();
      onResolved(TARGET_LOWER, [
        { abi: collisionAbiA, kind: 'verified', label: 'full match' },
        { abi: collisionAbiB, kind: 'custom', label: 'custom ABI' },
      ]);
      onResolved(READER_LOWER, [{ abi: tokenAbi, kind: 'verified', label: 'full match' }]);
    });

    expect(screen.getAllByTestId('trace-decoded-call').map(node => node.textContent)).toEqual([
      'f119432(to: 0x000000…000007, amount: 64)full match',
      'g17400(id: 7, data: 0xa9059cbb…000003e8 → call #0)custom ABI',
      'transfer(to: 0x111111…111111, amount: 1000) → returns ok: true',
    ]);
    expect(screen.getAllByTestId('trace-abi-chip').map(node => node.textContent)).toEqual([
      'full match',
      'custom ABI',
    ]);
  });

  it('replaces the plain revert line with the decoded revert in decoded mode', async () => {
    const errorOutput = encodeErrorResult({
      abi: parseAbi(['error Error(string)']),
      errorName: 'Error',
      args: ['ERC20: insufficient allowance'],
    });
    requestMock.mockResolvedValue({
      type: 'CALL',
      from: SENDER,
      to: TARGET,
      gas: '0x5208',
      gasUsed: '0x5208',
      input: transferInput,
      output: errorOutput,
      error: 'execution reverted',
      revertReason: 'execution reverted',
    });
    renderCard();
    expand();

    expect(await screen.findByTestId('trace-decoded-revert')).toHaveTextContent(
      'revert: ERC20: insufficient allowance',
    );
    expect(screen.getByText('error: execution reverted')).toBeVisible();
    expect(screen.queryByText('revert: execution reverted')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('call-trace-mode-raw'));
    expect(screen.getByText('revert: execution reverted')).toBeVisible();
    expect(screen.queryByTestId('trace-decoded-revert')).not.toBeInTheDocument();
  });

  it('shows a resolving note while ABI lookups are in flight', async () => {
    requestMock.mockResolvedValue(decodedFixture());
    vi.mocked(resolveTraceAbis).mockReturnValueOnce(new Promise<never>(() => {}));
    renderCard();
    expand();

    expect(await screen.findByTestId('call-trace-abi-pending')).toHaveTextContent(
      'Resolving contract ABIs…',
    );
  });

  it('keeps selectors only and explains the budget when ABI lookups time out', async () => {
    requestMock.mockResolvedValue(decodedFixture());
    vi.mocked(resolveTraceAbis).mockResolvedValueOnce({
      resolved: new Map(),
      timedOut: [TARGET_LOWER, READER_LOWER],
    });
    renderCard();
    expand();

    expect(await screen.findByTestId('call-trace-abi-timeout')).toHaveTextContent(
      'ABI lookup stopped after 10s — 2 address(es) show selectors only.',
    );
    expect(screen.queryByTestId('call-trace-abi-pending')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trace-decoded-call')).not.toBeInTheDocument();
    expect(screen.getByText(toFunctionSelector(forwardAbi[0]))).toBeVisible();
    expect(screen.getByText(toFunctionSelector(tokenAbi[0]))).toBeVisible();
  });

  it('toggles between decoded and raw rendering while keeping selectors visible', async () => {
    requestMock.mockResolvedValue(decodedFixture());
    renderCard();
    expand();
    expect(await screen.findByText('2 calls · depth 1')).toBeVisible();
    const onResolved = abiCallback();
    act(() => {
      onResolved(TARGET_LOWER, [{ abi: forwardAbi, kind: 'verified', label: 'full match' }]);
      onResolved(READER_LOWER, [{ abi: tokenAbi, kind: 'verified', label: 'full match' }]);
    });
    expect(screen.getAllByTestId('trace-decoded-call')).toHaveLength(2);

    const decodedButton = screen.getByTestId('call-trace-mode-decoded');
    const rawButton = screen.getByTestId('call-trace-mode-raw');
    expect(decodedButton).toHaveAttribute('aria-pressed', 'true');
    expect(rawButton).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(rawButton);
    expect(rawButton).toHaveAttribute('aria-pressed', 'true');
    expect(decodedButton).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('trace-decoded-call')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trace-return-values')).not.toBeInTheDocument();
    expect(screen.getByText(toFunctionSelector(forwardAbi[0]))).toBeVisible();
    expect(screen.getByText(toFunctionSelector(tokenAbi[0]))).toBeVisible();

    fireEvent.click(decodedButton);
    expect(decodedButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByTestId('trace-decoded-call')).toHaveLength(2);
  });

  it('ignores late ABI answers and resets the mode after the tx hash changes', async () => {
    const TX_B = `0x${'cd'.repeat(32)}`;
    requestMock.mockResolvedValue(decodedFixture());
    const { rerender } = renderCard();
    expand();
    expect(await screen.findByText('2 calls · depth 1')).toBeVisible();
    const staleOnResolved = abiCallback();
    act(() => {
      staleOnResolved(TARGET_LOWER, [{ abi: forwardAbi, kind: 'verified', label: 'full match' }]);
    });
    expect(screen.getAllByTestId('trace-decoded-call')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('call-trace-mode-raw'));

    rerender(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
        <CallTraceCard chainId={1} txHash={TX_B} txGasUsed="100000" />
      </MemoryRouter>,
    );
    expand();
    expect(await screen.findByText('2 calls · depth 1')).toBeVisible();
    expect(screen.getByTestId('call-trace-mode-decoded')).toHaveAttribute('aria-pressed', 'true');

    act(() => {
      staleOnResolved(TARGET_LOWER, [{ abi: forwardAbi, kind: 'verified', label: 'full match' }]);
    });
    expect(screen.queryByTestId('trace-decoded-call')).not.toBeInTheDocument();
  });
});
