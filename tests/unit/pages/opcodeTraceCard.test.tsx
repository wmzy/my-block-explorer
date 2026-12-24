import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import { OpcodeTraceCard } from '@/views/Transactions/detail/OpcodeTraceCard';
import type {
  FailedFramePc,
  HotPcRow,
  OpcodeFrame,
  OpcodeGasRow,
  OpcodeTraceAnalysis,
  StructLogStep,
} from '@/util/opcodeTrace';
import { TimeoutError } from '@/util/withTimeout';

const { fetchOpcodeTraceMock, isUnsupportedMock } = vi.hoisted(() => ({
  fetchOpcodeTraceMock: vi.fn(),
  isUnsupportedMock: vi.fn(),
}));
vi.mock('@/util/opcodeTraceRpc', () => ({
  fetchOpcodeTrace: fetchOpcodeTraceMock,
  isOpcodeTraceUnsupportedError: isUnsupportedMock,
  OPCODE_TRACE_BUDGET_MS: 15_000,
}));

const CHAIN_ID = 1;
const TX_HASH = `0x${'ab'.repeat(32)}`;
const TX_HASH_B = `0x${'cd'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const ROOT_TO = '0x5fbd2a5Bd8b7f0e6C3A19F4E8D7C0b5A2e1d0aA3';
const EOA = '0x000000000000000000000000000000000000beef';
const READER = '0xa16E02E8b7C5d4F3a9B1c8E0d2F4a6B8F5B5d2be';
const CHILD = '0x3333333333333333333333333333333333333333';

const ROOT_LABEL = '#0 CALL 0x5fbd…0aa3 0x12345678';
const EOA_LABEL = '#1 CALL 0x0000…beef';
const READER_LABEL = '#2 STATICCALL 0xa16E02E8…F5B5d2be 0x12345678';
const CHILD_LABEL = '#3 CALL 0x3333…3333';

const step = (pc: number, op: string, gas: number, gasCost: number, depth: number) => ({
  pc,
  op,
  gas,
  gasCost,
  depth,
});

// Depth-first order: root (#0) → value transfer to an EOA (#1, no steps) → reverting
// static call (#2) → out-of-gas call (#3). `REVERT_STEP` and `OOG_STEP` index `steps`.
const steps: StructLogStep[] = [
  step(0, 'PUSH1', 100000, 3, 1),
  step(2, 'PUSH1', 99997, 3, 1),
  step(4, 'CALL', 99994, 23300, 1),
  step(5, 'PUSH1', 76694, 3, 1),
  step(7, 'PUSH32', 76691, 3, 1),
  step(39, 'PUSH1', 76688, 3, 1),
  step(41, 'PUSH1', 76685, 3, 1),
  step(43, 'PUSH1', 76682, 3, 1),
  step(45, 'STATICCALL', 76679, 26679, 1),
  step(0, 'PUSH1', 20000, 3, 2),
  step(2, 'PUSH1', 19997, 3, 2),
  step(4, 'MSTORE', 19994, 3, 2),
  step(5, 'DUP2', 19991, 3, 2),
  step(6, 'SWAP1', 19988, 3, 2),
  step(7, 'POP', 19985, 2, 2),
  step(8, 'PUSH1', 19983, 3, 2),
  step(10, 'PUSH1', 19980, 3, 2),
  step(12, 'SLOAD', 19977, 2100, 2),
  step(13, 'SWAP2', 17877, 3, 2),
  step(14, 'SWAP1', 17874, 3, 2),
  step(15, 'POP', 17871, 2, 2),
  step(150, 'JUMPDEST', 17869, 1, 2),
  step(151, 'PUSH1', 17868, 3, 2),
  step(153, 'PUSH2', 17865, 3, 2),
  step(156, 'REVERT', 17862, 0, 2),
  step(46, 'JUMPDEST', 50000, 1, 1),
  step(47, 'PUSH1', 49997, 3, 1),
  step(49, 'CALL', 49994, 30000, 1),
  step(0, 'PUSH1', 20000, 3, 2),
  step(2, 'PUSH1', 19997, 3, 2),
  step(4, 'SSTORE', 19994, 22100, 2),
  step(50, 'STOP', 19994, 0, 1),
];
const REVERT_STEP = 24;
const OOG_STEP = 30;

const frames: OpcodeFrame[] = [
  {
    index: 0,
    callType: 'CALL',
    from: SENDER,
    to: ROOT_TO,
    selector: '0x12345678',
    error: null,
    revertReason: null,
    failed: false,
    label: ROOT_LABEL,
    depth: 1,
    firstPc: 0,
    lastPc: 50,
    firstStep: 0,
    lastStep: 31,
    stepCount: 13,
    gas: 19004,
  },
  {
    index: 1,
    callType: 'CALL',
    from: ROOT_TO,
    to: EOA,
    selector: null,
    error: null,
    revertReason: null,
    failed: false,
    label: EOA_LABEL,
    depth: null,
    firstPc: null,
    lastPc: null,
    firstStep: null,
    lastStep: null,
    stepCount: 0,
    gas: 0,
  },
  {
    index: 2,
    callType: 'STATICCALL',
    from: ROOT_TO,
    to: READER,
    selector: '0x12345678',
    error: 'execution reverted',
    revertReason: null,
    failed: true,
    label: READER_LABEL,
    depth: 2,
    firstPc: 0,
    lastPc: 156,
    firstStep: 9,
    lastStep: REVERT_STEP,
    stepCount: 16,
    gas: 2138,
  },
  {
    index: 3,
    callType: 'CALL',
    from: ROOT_TO,
    to: CHILD,
    selector: null,
    error: 'out of gas',
    revertReason: null,
    failed: true,
    label: CHILD_LABEL,
    depth: 2,
    firstPc: 0,
    lastPc: 4,
    firstStep: 28,
    lastStep: OOG_STEP,
    stepCount: 3,
    gas: 22106,
  },
];

const failedFrames: FailedFramePc[] = [
  {
    frameIndex: 2,
    frameLabel: READER_LABEL,
    error: 'execution reverted',
    revertReason: null,
    pc: 156,
    op: 'REVERT',
    stepIndex: REVERT_STEP,
    fromLastStep: false,
  },
  {
    frameIndex: 3,
    frameLabel: CHILD_LABEL,
    error: 'out of gas',
    revertReason: null,
    pc: 4,
    op: 'SSTORE',
    stepIndex: OOG_STEP,
    fromLastStep: true,
  },
];

const opcodeGas: OpcodeGasRow[] = [
  { op: 'SSTORE', category: 'storage', count: 1, gas: 22100, share: 0.51099 },
  { op: 'CALL', category: 'call', count: 2, gas: 12300, share: 0.28442 },
  { op: 'STATICCALL', category: 'call', count: 1, gas: 6679, share: 0.15443 },
  { op: 'SLOAD', category: 'storage', count: 1, gas: 2100, share: 0.04856 },
  { op: 'PUSH1', category: 'push', count: 12, gas: 36, share: 0.00083 },
  { op: 'SWAP1', category: 'swap', count: 2, gas: 6, share: 0.00014 },
  { op: 'POP', category: 'stack', count: 2, gas: 4, share: 0.00009 },
  { op: 'PUSH2', category: 'push', count: 1, gas: 3, share: 0.00007 },
  { op: 'PUSH32', category: 'push', count: 1, gas: 3, share: 0.00007 },
  { op: 'MSTORE', category: 'memory', count: 1, gas: 3, share: 0.00007 },
  { op: 'DUP2', category: 'dup', count: 1, gas: 3, share: 0.00007 },
  { op: 'SWAP2', category: 'swap', count: 1, gas: 3, share: 0.00007 },
  { op: 'JUMPDEST', category: 'control', count: 2, gas: 2, share: 0.00005 },
  { op: 'REVERT', category: 'control', count: 1, gas: 0, share: 0 },
  { op: 'STOP', category: 'control', count: 1, gas: 0, share: 0 },
];

const hotPcs: HotPcRow[] = [
  {
    frameIndex: 3,
    frameLabel: CHILD_LABEL,
    pc: 4,
    op: 'SSTORE',
    count: 1,
    gas: 22100,
    share: 0.51099,
  },
  {
    frameIndex: 0,
    frameLabel: ROOT_LABEL,
    pc: 49,
    op: 'CALL',
    count: 1,
    gas: 10000,
    share: 0.2312,
  },
  {
    frameIndex: 0,
    frameLabel: ROOT_LABEL,
    pc: 45,
    op: 'STATICCALL',
    count: 1,
    gas: 6679,
    share: 0.15443,
  },
];

const analysisFixture = (): OpcodeTraceAnalysis => ({
  totalSteps: steps.length,
  analyzedSteps: steps.length,
  partial: false,
  failed: false,
  returnValue: '0x',
  gasUsed: 80000,
  steps: [...steps],
  frames: [...frames],
  failedFrames: [...failedFrames],
  opcodeGas: [...opcodeGas],
  hotPcs: [...hotPcs],
  totalGas: 43248,
  callTracerAvailable: true,
});

const CAVEAT_PATTERN =
  /Gas is each opcode.s own charge reported by the node.s struct logger; gas forwarded by call opcodes is excluded so it is not counted twice\. Intrinsic transaction gas and gas refunds are not part of this table\./;

const renderCard = (txHash = TX_HASH) =>
  render(<OpcodeTraceCard chainId={CHAIN_ID} txHash={txHash} />);

const expand = () => fireEvent.click(screen.getByTestId('opcode-trace-header'));

const cellTexts = (row: HTMLElement): string[] =>
  Array.from(row.children).map(cell => cell.textContent ?? '');

const stepTokens = (row: HTMLElement): string[] =>
  Array.from(row.children).map(tok => tok.textContent ?? '');

describe('OpcodeTraceCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isUnsupportedMock.mockReturnValue(false);
  });

  it('fetches lazily on first expand and re-expands to the settled analysis without refetching', async () => {
    fetchOpcodeTraceMock.mockResolvedValue(analysisFixture());
    renderCard();

    expect(screen.getByTestId('opcode-trace-header')).toHaveAttribute('aria-expanded', 'false');
    expect(fetchOpcodeTraceMock).not.toHaveBeenCalled();
    expect(screen.queryByText('Fetching opcode trace…')).not.toBeInTheDocument();

    expand();

    expect(fetchOpcodeTraceMock).toHaveBeenCalledTimes(1);
    expect(fetchOpcodeTraceMock).toHaveBeenCalledWith(CHAIN_ID, TX_HASH);
    expect(screen.getByText('Fetching opcode trace…')).toBeVisible();
    expect(screen.queryByTestId('opcode-gas-table')).not.toBeInTheDocument();

    expect(await screen.findByText('Gas by opcode')).toBeVisible();
    expect(fetchOpcodeTraceMock).toHaveBeenCalledTimes(1);

    expand();
    expect(screen.queryByText('Gas by opcode')).not.toBeInTheDocument();

    expand();
    expect(await screen.findByText('Gas by opcode')).toBeVisible();
    expect(fetchOpcodeTraceMock).toHaveBeenCalledTimes(1);
  });

  it('renders step stats, failed frames, gas by opcode, hot PCs and the gas caveat', async () => {
    fetchOpcodeTraceMock.mockResolvedValue(analysisFixture());
    renderCard();
    expand();

    expect(await screen.findByText('Gas by opcode')).toBeVisible();
    expect(screen.getByTestId('opcode-trace-header')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Opcodes & Gas')).toBeVisible();
    expect(screen.getByText('32 steps · 3 frames · 2 failed')).toBeVisible();

    expect(screen.getByText('Failed frames')).toBeVisible();
    const failed = screen.getAllByTestId('opcode-failed-frame');
    expect(failed).toHaveLength(2);
    expect(within(failed[0]).getByText(READER_LABEL)).toBeVisible();
    expect(within(failed[0]).getByText('execution reverted')).toBeVisible();
    expect(within(failed[1]).getByText(CHILD_LABEL)).toBeVisible();
    expect(within(failed[1]).getByText('out of gas')).toBeVisible();
    const pcButtons = screen.getAllByTestId('opcode-failed-pc');
    expect(pcButtons).toHaveLength(2);
    expect(pcButtons[0]).toHaveTextContent('revert: pc 156 · REVERT');
    expect(pcButtons[1]).toHaveTextContent('last step: pc 4 · SSTORE');
    expect(pcButtons[0]).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('opcode-step-window')).not.toBeInTheDocument();

    expect(screen.getByRole('table', { name: 'Gas by opcode' })).toBeVisible();
    const gasRows = within(screen.getByTestId('opcode-gas-table')).getAllByTestId('opcode-gas-row');
    expect(gasRows.map(cellTexts)).toEqual([
      ['SSTORE', '1', '22,100', '51.1%'],
      ['CALL', '2', '12,300', '28.4%'],
      ['STATICCALL', '1', '6,679', '15.4%'],
      ['SLOAD', '1', '2,100', '4.9%'],
      ['PUSH1', '12', '36', '0.1%'],
      ['SWAP1', '2', '6', '0.0%'],
      ['POP', '2', '4', '0.0%'],
      ['PUSH2', '1', '3', '0.0%'],
      ['PUSH32', '1', '3', '0.0%'],
      ['MSTORE', '1', '3', '0.0%'],
      ['DUP2', '1', '3', '0.0%'],
      ['SWAP2', '1', '3', '0.0%'],
      ['JUMPDEST', '2', '2', '0.0%'],
      ['REVERT', '1', '0', '0.0%'],
      ['STOP', '1', '0', '0.0%'],
    ]);
    expect(screen.queryByTestId('opcode-gas-more')).not.toBeInTheDocument();

    expect(screen.getByRole('table', { name: 'Hot PCs' })).toBeVisible();
    const hotRows = within(screen.getByTestId('opcode-hot-pcs')).getAllByTestId(
      'opcode-hot-pc-row',
    );
    expect(hotRows.map(cellTexts)).toEqual([
      [CHILD_LABEL, '4', 'SSTORE', '1', '22,100'],
      [ROOT_LABEL, '49', 'CALL', '1', '10,000'],
      [ROOT_LABEL, '45', 'STATICCALL', '1', '6,679'],
    ]);
    expect(within(hotRows[0]).getByText(CHILD_LABEL)).toHaveAttribute('title', CHILD_LABEL);

    expect(screen.getByTestId('opcode-trace-caveat')).toHaveTextContent(CAVEAT_PATTERN);
    expect(screen.queryByTestId('opcode-trace-partial')).not.toBeInTheDocument();
    expect(screen.queryByTestId('opcode-trace-no-calltracer')).not.toBeInTheDocument();
  });

  it('opens one step window at a time, ending at the failing step', async () => {
    fetchOpcodeTraceMock.mockResolvedValue(analysisFixture());
    renderCard();
    expand();
    expect(await screen.findByText('Gas by opcode')).toBeVisible();

    const [revertButton, oogButton] = screen.getAllByTestId('opcode-failed-pc');
    fireEvent.click(revertButton);

    const window = screen.getByTestId('opcode-step-window');
    expect(
      within(screen.getAllByTestId('opcode-failed-frame')[0]).getByTestId('opcode-step-window'),
    ).toBe(window);
    const rows = within(window).getAllByTestId('opcode-step-row');
    expect(rows).toHaveLength(12);
    expect(stepTokens(rows[0])).toEqual(['pc 6', 'SWAP1', 'gas 19,988', '−3', 'depth 2']);
    expect(rows[10]).toHaveTextContent('pc 153');
    const target = rows[rows.length - 1];
    expect(target).toHaveAttribute('data-target', 'true');
    expect(stepTokens(target)).toEqual(['pc 156', 'REVERT', 'gas 17,862', '−0', 'depth 2']);
    expect(rows.filter(row => row.getAttribute('data-target') === 'true')).toEqual([target]);
    expect(revertButton).toHaveAttribute('aria-expanded', 'true');
    expect(oogButton).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(revertButton);
    expect(screen.queryByTestId('opcode-step-window')).not.toBeInTheDocument();
    expect(revertButton).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(revertButton);
    fireEvent.click(oogButton);
    const windows = screen.getAllByTestId('opcode-step-window');
    expect(windows).toHaveLength(1);
    expect(
      within(screen.getAllByTestId('opcode-failed-frame')[1]).getByTestId('opcode-step-window'),
    ).toBe(windows[0]);
    const oogRows = within(windows[0]).getAllByTestId('opcode-step-row');
    expect(oogRows).toHaveLength(3);
    expect(oogRows[0]).toHaveTextContent('pc 0');
    expect(oogRows[2]).toHaveAttribute('data-target', 'true');
    expect(stepTokens(oogRows[2])).toEqual(['pc 4', 'SSTORE', 'gas 19,994', '−22,100', 'depth 2']);
    expect(revertButton).toHaveAttribute('aria-expanded', 'false');
    expect(oogButton).toHaveAttribute('aria-expanded', 'true');
  });

  it('marks partial analyses and shows failed PCs as plain text when steps are unavailable', async () => {
    const base = analysisFixture();
    fetchOpcodeTraceMock.mockResolvedValue({
      ...base,
      totalSteps: 250_000,
      analyzedSteps: 200_000,
      partial: true,
      steps: [],
      failedFrames: [
        base.failedFrames[0],
        {
          frameIndex: 1,
          frameLabel: EOA_LABEL,
          error: 'out of gas',
          revertReason: null,
          pc: null,
          op: null,
          stepIndex: null,
          fromLastStep: false,
        },
      ],
    });
    renderCard();
    expand();

    expect(await screen.findByTestId('opcode-trace-partial')).toHaveTextContent(
      'Showing the first 200,000 of 250,000 steps; aggregates cover the analyzed prefix only.',
    );
    expect(within(screen.getByTestId('opcode-trace-partial')).getByText('partial')).toBeVisible();
    expect(screen.getByText('250,000 steps · 3 frames · 2 failed · partial')).toBeVisible();

    expect(screen.queryByTestId('opcode-failed-pc')).not.toBeInTheDocument();
    const plainPc = screen.getByText('revert: pc 156 · REVERT');
    expect(plainPc.tagName).toBe('SPAN');
    expect(screen.getByText('no steps recorded')).toBeVisible();
    expect(screen.queryByTestId('opcode-step-window')).not.toBeInTheDocument();
    expect(screen.getByTestId('opcode-gas-table')).toBeVisible();
  });

  it('explains when the node reports no opcode steps', async () => {
    fetchOpcodeTraceMock.mockResolvedValue({
      ...analysisFixture(),
      totalSteps: 0,
      analyzedSteps: 0,
      steps: [],
      frames: [],
      failedFrames: [],
      opcodeGas: [],
      hotPcs: [],
      totalGas: 0,
      gasUsed: 0,
    });
    renderCard();
    expand();

    expect(await screen.findByTestId('opcode-trace-empty')).toHaveTextContent(
      'No opcode steps reported by this node. A plain value transfer runs no bytecode; Anvil only records opcode steps when started with --steps-tracing.',
    );
    expect(screen.getByText('0 steps · 0 frames')).toBeVisible();
    expect(screen.queryByTestId('opcode-gas-table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('opcode-trace-caveat')).not.toBeInTheDocument();
  });

  it('renders the honest not-supported state when the node lacks the struct logger', async () => {
    isUnsupportedMock.mockReturnValueOnce(true);
    fetchOpcodeTraceMock.mockRejectedValueOnce(new Error('Method not found'));
    renderCard();
    expand();

    expect(await screen.findByTestId('opcode-trace-unsupported')).toHaveTextContent(
      'Opcode trace not supported by this RPC — the endpoint does not implement debug_traceTransaction with the default struct logger. Everything else on this page is unaffected.',
    );
    expect(isUnsupportedMock).toHaveBeenCalledWith(expect.anything());
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('opcode-gas-table')).not.toBeInTheDocument();
  });

  it('degrades other failures to an error state whose Retry refetches', async () => {
    fetchOpcodeTraceMock.mockRejectedValueOnce(new Error('gateway timeout'));
    renderCard();
    expand();

    expect(
      await screen.findByText('Failed to fetch the opcode trace from this RPC.'),
    ).toBeVisible();
    expect(screen.queryByTestId('opcode-trace-unsupported')).not.toBeInTheDocument();

    fetchOpcodeTraceMock.mockResolvedValueOnce(analysisFixture());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Gas by opcode')).toBeVisible();
    expect(fetchOpcodeTraceMock).toHaveBeenCalledTimes(2);
  });

  it('reports a timeout with the request budget', async () => {
    fetchOpcodeTraceMock.mockRejectedValueOnce(
      new TimeoutError('Opcode trace timed out after 15000ms'),
    );
    renderCard();
    expand();

    expect(
      await screen.findByText('This RPC did not return an opcode trace within 15 seconds.'),
    ).toBeVisible();
  });

  it('shows the top 20 opcodes by gas and notes the rest', async () => {
    const manyOpcodes: OpcodeGasRow[] = Array.from({ length: 25 }, (_, index) => ({
      op: `OP${index}`,
      category: 'other',
      count: 1,
      gas: 1000 - index,
      share: 0.04,
    }));
    fetchOpcodeTraceMock.mockResolvedValue({ ...analysisFixture(), opcodeGas: manyOpcodes });
    renderCard();
    expand();

    const rows = await within(await screen.findByTestId('opcode-gas-table')).findAllByTestId(
      'opcode-gas-row',
    );
    expect(rows).toHaveLength(20);
    expect(rows[0]).toHaveTextContent('OP0');
    expect(rows[19]).toHaveTextContent('OP19');
    expect(screen.getByTestId('opcode-gas-more')).toHaveTextContent(
      'Showing top 20 of 25 opcodes by gas.',
    );
  });

  it('explains depth-inferred frames when the call tracer is unavailable', async () => {
    fetchOpcodeTraceMock.mockResolvedValue({
      ...analysisFixture(),
      callTracerAvailable: false,
    });
    renderCard();
    expand();

    expect(await screen.findByTestId('opcode-trace-no-calltracer')).toHaveTextContent(
      'Call frames could not be aligned with the call tracer — frame labels are inferred from depth and call gas may include forwarded amounts.',
    );
  });

  it('ignores a late response from a previous tx hash after the props change', async () => {
    let resolveA: (analysis: OpcodeTraceAnalysis) => void = () => {};
    const pendingA = new Promise<OpcodeTraceAnalysis>(resolve => {
      resolveA = resolve;
    });
    const analysisB: OpcodeTraceAnalysis = {
      ...analysisFixture(),
      opcodeGas: [opcodeGas[0]],
      hotPcs: [],
    };
    fetchOpcodeTraceMock.mockReturnValueOnce(pendingA).mockResolvedValueOnce(analysisB);
    const { rerender } = renderCard();

    expand();
    expect(screen.getByText('Fetching opcode trace…')).toBeVisible();

    rerender(<OpcodeTraceCard chainId={CHAIN_ID} txHash={TX_HASH_B} />);
    expect(screen.getByTestId('opcode-trace-header')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Fetching opcode trace…')).not.toBeInTheDocument();

    expand();
    expect(await screen.findByText('Gas by opcode')).toBeVisible();
    expect(fetchOpcodeTraceMock.mock.calls).toEqual([
      [CHAIN_ID, TX_HASH],
      [CHAIN_ID, TX_HASH_B],
    ]);
    expect(screen.getAllByTestId('opcode-gas-row')).toHaveLength(1);
    expect(screen.queryByTestId('opcode-hot-pcs')).not.toBeInTheDocument();

    await act(async () => {
      resolveA(analysisFixture());
    });

    expect(screen.getAllByTestId('opcode-gas-row')).toHaveLength(1);
    expect(screen.queryByTestId('opcode-hot-pcs')).not.toBeInTheDocument();
    expect(screen.getByTestId('opcode-trace-header')).toHaveAttribute('aria-expanded', 'true');
  });
});
