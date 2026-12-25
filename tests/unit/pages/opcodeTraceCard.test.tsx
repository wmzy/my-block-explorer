import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import { OpcodeTraceCard } from '@/views/Transactions/detail/OpcodeTraceCard';
import { shortAddress } from '@/components/ui/EnsInline';
import type { DisassemblyInstruction } from '@/util/evmDisassemble';
import type {
  FailedFramePc,
  FrameStackTrace,
  HotPcRow,
  OpcodeFrame,
  OpcodeGasRow,
  OpcodeTraceAnalysis,
  StructLogStep,
} from '@/util/opcodeTrace';
import type { FrameCode } from '@/util/opcodeTraceRpc';
import { ApiError } from '@/util/apiError';
import { TimeoutError } from '@/util/withTimeout';

const {
  fetchOpcodeTraceMock,
  isUnsupportedMock,
  fetchOpcodeStackTraceMock,
  fetchFrameCodeMock,
  fetchFrameSourceMapMock,
  disassembleMock,
} = vi.hoisted(() => ({
  fetchOpcodeTraceMock: vi.fn(),
  isUnsupportedMock: vi.fn(),
  fetchOpcodeStackTraceMock: vi.fn(),
  fetchFrameCodeMock: vi.fn(),
  fetchFrameSourceMapMock: vi.fn(),
  disassembleMock: vi.fn(),
}));
vi.mock('@/services/contractSourceMap', () => ({
  fetchFrameSourceMap: fetchFrameSourceMapMock,
  FRAME_SOURCE_MAP_BUDGET_MS: 20_000,
}));
vi.mock('@/util/opcodeTraceRpc', () => ({
  fetchOpcodeTrace: fetchOpcodeTraceMock,
  isOpcodeTraceUnsupportedError: isUnsupportedMock,
  OPCODE_TRACE_BUDGET_MS: 15_000,
  fetchOpcodeStackTrace: fetchOpcodeStackTraceMock,
  fetchFrameCode: fetchFrameCodeMock,
  OPCODE_STACK_BUDGET_MS: 20_000,
}));
// The inspector only consumes `DisassemblyInstruction` rows, so the decoder is mocked and the
// rows are scripted per bytecode; the decoder itself has its own unit tests.
vi.mock('@/util/evmDisassemble', () => ({ disassembleBytecode: disassembleMock }));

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
    input: null,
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
    input: null,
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
    input: null,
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
    input: null,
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

  describe('frame inspector', () => {
    const BLOCK_NUMBER = 100;
    const READER_CODE = '0x6080604052';

    const instruction = (
      pc: number,
      op: string,
      overrides: Partial<DisassemblyInstruction> = {},
    ): DisassemblyInstruction => ({
      pc,
      opcode: 0x60,
      op,
      immediate: null,
      size: op.startsWith('PUSH') ? 2 : 1,
      category: 'stack',
      description: `${op} description`,
      truncated: false,
      ...overrides,
    });

    // Instruction pcs mirror frame #2's executed pcs; pc 600 never ran and pc 153 is a PUSH2
    // whose immediate is cut off by the end of the code.
    const readerInstructions = (): DisassemblyInstruction[] => [
      instruction(0, 'PUSH1', { immediate: '0x80' }),
      instruction(2, 'PUSH1', { immediate: '0x40' }),
      instruction(4, 'MSTORE'),
      instruction(5, 'DUP2'),
      instruction(6, 'SWAP1'),
      instruction(7, 'POP'),
      instruction(8, 'PUSH1', { immediate: '0x00' }),
      instruction(10, 'PUSH1', { immediate: '0x20' }),
      instruction(12, 'SLOAD'),
      instruction(13, 'SWAP2'),
      instruction(14, 'SWAP1'),
      instruction(15, 'POP'),
      instruction(150, 'JUMPDEST'),
      instruction(151, 'PUSH1', { immediate: '0x00' }),
      instruction(153, 'PUSH2', { immediate: '0x00', truncated: true }),
      instruction(156, 'REVERT'),
      instruction(600, 'JUMPDEST'),
    ];

    const READER_SUMMARY =
      '23 bytes · 17 instructions · code read at block 99 (the block before this transaction)';

    const stackTraceFixture = (overrides: Partial<FrameStackTrace> = {}): FrameStackTrace => ({
      frameIndex: 2,
      frameLabel: READER_LABEL,
      steps: steps.slice(9, 25).map((entry, index) => ({
        ...entry,
        stack:
          index === 0
            ? ['0x80', '0x40', '0x01', '0x02', '0x03']
            : index === 1
              ? []
              : ['0x80', '0x40'],
      })),
      totalSteps: 16,
      truncated: false,
      ...overrides,
    });

    const bigStepsAnalysis = (): OpcodeTraceAnalysis => {
      const base = analysisFixture();
      const manySteps: StructLogStep[] = [
        ...Array.from({ length: 450 }, (_, index) => step(index, 'PUSH1', 1000 - index, 3, 1)),
        step(0, 'PUSH1', 100, 3, 2),
        step(2, 'PUSH1', 97, 3, 2),
        step(4, 'STOP', 94, 0, 2),
      ];
      return {
        ...base,
        totalSteps: 453,
        analyzedSteps: 453,
        steps: manySteps,
        frames: [
          { ...base.frames[0], firstStep: 0, lastStep: 449, stepCount: 450 },
          {
            ...base.frames[2],
            index: 1,
            label: '#1 STATICCALL 0x2222…2222',
            firstStep: 450,
            lastStep: 452,
            stepCount: 3,
            depth: 2,
          },
        ],
        failedFrames: [],
        hotPcs: [],
        opcodeGas: [base.opcodeGas[0]],
      };
    };

    const deferred = <T extends object>() => {
      let resolve: (value: T) => void = () => {};
      let reject: (reason: unknown) => void = () => {};
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    const renderInspector = async (
      analysis: OpcodeTraceAnalysis = analysisFixture(),
      blockNumber: number | null = BLOCK_NUMBER,
    ) => {
      fetchOpcodeTraceMock.mockResolvedValue(analysis);
      render(<OpcodeTraceCard chainId={CHAIN_ID} txHash={TX_HASH} blockNumber={blockNumber} />);
      expand();
      return screen.findByTestId('opcode-frame-inspector');
    };

    const inspector = () => screen.getByTestId('opcode-frame-inspector');
    const selectFrame = (index: number) =>
      fireEvent.change(screen.getByTestId('opcode-frame-select'), {
        target: { value: String(index) },
      });
    const stepRows = () => within(inspector()).queryAllByTestId('opcode-frame-step-row');
    const disassemblyRows = () =>
      within(inspector()).queryAllByTestId('opcode-frame-disassembly-row');

    beforeEach(() => {
      fetchOpcodeStackTraceMock.mockReset();
      fetchFrameCodeMock.mockReset();
      fetchFrameSourceMapMock.mockReset();
      fetchFrameSourceMapMock.mockReturnValue(new Promise(() => {}));
      disassembleMock.mockReset();
      disassembleMock.mockReturnValue([]);
    });

    it('lists frames that ran steps, preselects the first failed frame and shows its executed path', async () => {
      await renderInspector();

      const select = screen.getByTestId('opcode-frame-select');
      expect(select).toHaveAttribute('aria-label', 'Frame to inspect');
      expect(select).toHaveValue('2');
      expect(
        within(select)
          .getAllByRole('option')
          .map(option => option.textContent),
      ).toEqual([
        `${ROOT_LABEL} · 13 steps`,
        `${READER_LABEL} · 16 steps`,
        `${CHILD_LABEL} · 3 steps`,
      ]);

      expect(within(inspector()).getByText('Inspect frame')).toBeVisible();
      expect(within(inspector()).getByTestId('opcode-frame-load-code')).toHaveTextContent(
        'Load disassembly',
      );
      expect(within(inspector()).getByTestId('opcode-frame-load-stack')).toHaveTextContent(
        'Load stack',
      );
      expect(
        within(inspector()).queryByTestId('opcode-frame-view-disassembly'),
      ).not.toBeInTheDocument();

      const rows = stepRows();
      expect(rows).toHaveLength(16);
      expect(rows[0]).toHaveAttribute('data-step-index', '0');
      expect(Array.from(rows[0].children).map(cell => cell.textContent)).toEqual([
        '#1',
        'pc 0',
        'PUSH1',
        'gas 20,000',
        '−3',
      ]);
      expect(rows[15]).toHaveAttribute('data-step-index', '15');
      expect(rows[15]).toHaveTextContent('pc 156');
      expect(within(inspector()).getByTestId('opcode-frame-steps-count')).toHaveTextContent(
        'Showing 16 of 16 steps',
      );
      expect(within(inspector()).queryByTestId('opcode-frame-steps-more')).not.toBeInTheDocument();
      expect(within(inspector()).queryByTestId('opcode-frame-stack-cell')).not.toBeInTheDocument();
    });

    it('falls back to the root frame when no failed frame ran steps', async () => {
      const base = analysisFixture();
      await renderInspector({
        ...base,
        failedFrames: [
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

      expect(screen.getByTestId('opcode-frame-select')).toHaveValue('0');
      // Only the root's own steps: the two children's 19 steps are not listed.
      expect(stepRows()).toHaveLength(13);
      expect(stepRows()[0]).toHaveAttribute('data-step-index', '0');
      expect(stepRows()[9]).toHaveTextContent('pc 46');
      expect(stepRows()[12]).toHaveAttribute('data-step-index', '12');
      expect(stepRows()[12]).toHaveTextContent('pc 50');
      expect(within(inspector()).getByTestId('opcode-frame-steps-count')).toHaveTextContent(
        'Showing 13 of 13 steps',
      );
    });

    it('hides the inspector when no frame ran steps', async () => {
      const base = analysisFixture();
      fetchOpcodeTraceMock.mockResolvedValue({
        ...base,
        frames: base.frames.map(frame => ({
          ...frame,
          firstStep: null,
          lastStep: null,
          stepCount: 0,
        })),
        failedFrames: [],
      });
      render(<OpcodeTraceCard chainId={CHAIN_ID} txHash={TX_HASH} blockNumber={BLOCK_NUMBER} />);
      expand();

      expect(await screen.findByTestId('opcode-gas-table')).toBeVisible();
      expect(screen.queryByTestId('opcode-frame-inspector')).not.toBeInTheDocument();
    });

    it('reads frame code from the node, summarizes it and switches to the disassembly view', async () => {
      const pendingCode = deferred<FrameCode>();
      fetchFrameCodeMock.mockReturnValue(pendingCode.promise);
      disassembleMock.mockReturnValue(readerInstructions());
      await renderInspector();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      expect(fetchFrameCodeMock).toHaveBeenCalledWith(CHAIN_ID, READER, BLOCK_NUMBER);
      expect(within(inspector()).getByTestId('opcode-frame-code-loading')).toHaveTextContent(
        'Reading code…',
      );
      expect(within(inspector()).queryByTestId('opcode-frame-load-code')).not.toBeInTheDocument();

      await act(async () => {
        pendingCode.resolve({ code: READER_CODE, at: 'prior-block' });
      });

      expect(within(inspector()).getByTestId('opcode-frame-code-summary')).toHaveTextContent(
        READER_SUMMARY,
      );
      expect(disassembleMock).toHaveBeenCalledWith(READER_CODE);
      expect(within(inspector()).queryByTestId('opcode-frame-code-caveat')).not.toBeInTheDocument();
      expect(within(inspector()).getByTestId('opcode-frame-view-disassembly')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(within(inspector()).getByTestId('opcode-frame-view-executed')).toHaveAttribute(
        'aria-pressed',
        'false',
      );

      const disassembly = within(inspector()).getByTestId('opcode-frame-disassembly');
      expect(within(disassembly).getByTestId('opcode-frame-executed-only')).not.toBeChecked();
      const rows = disassemblyRows();
      expect(rows).toHaveLength(17);
      expect(rows[0]).toHaveAttribute('data-pc', '0');
      expect(Array.from(rows[0].children).map(cell => cell.textContent)).toEqual([
        'pc 0',
        'PUSH1',
        '0x80',
        '×1',
      ]);
      expect(rows[0]).toHaveAttribute('data-executed', 'true');
      expect(rows[0]).toHaveAttribute('title', 'PUSH1 description');
      // A truncated PUSH2 shows its immediate with an ellipsis and explains it in the title.
      expect(rows[14]).toHaveAttribute('data-pc', '153');
      expect(Array.from(rows[14].children).map(cell => cell.textContent)).toEqual([
        'pc 153',
        'PUSH2',
        '0x00…',
        '×1',
      ]);
      expect(rows[14]).toHaveAttribute(
        'title',
        'PUSH2 description PUSH immediate cut off by the end of the code.',
      );
      // Never executed: no count cell and no executed marker.
      expect(rows[16]).toHaveAttribute('data-pc', '600');
      expect(rows[16]).not.toHaveAttribute('data-executed');
      expect(Array.from(rows[16].children).map(cell => cell.textContent)).toEqual([
        'pc 600',
        'JUMPDEST',
      ]);
      expect(within(disassembly).getByTestId('opcode-frame-disassembly-count')).toHaveTextContent(
        'Showing 17 of 17 instructions',
      );

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-view-executed'));
      expect(within(inspector()).queryByTestId('opcode-frame-disassembly')).not.toBeInTheDocument();
      expect(within(inspector()).getByTestId('opcode-frame-view-executed')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(stepRows()).toHaveLength(16);

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-view-disassembly'));
      expect(disassemblyRows()).toHaveLength(17);
    });

    it('filters the disassembly to executed instructions', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'block' });
      disassembleMock.mockReturnValue(readerInstructions());
      await renderInspector();
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');

      expect(within(inspector()).getByTestId('opcode-frame-code-summary')).toHaveTextContent(
        '23 bytes · 17 instructions · code read at the end of block 100',
      );
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-executed-only'));
      expect(within(inspector()).getByTestId('opcode-frame-executed-only')).toBeChecked();
      const rows = disassemblyRows();
      expect(rows).toHaveLength(16);
      expect(rows.some(row => row.getAttribute('data-pc') === '600')).toBe(false);
      expect(rows.every(row => row.getAttribute('data-executed') === 'true')).toBe(true);
      expect(within(inspector()).getByTestId('opcode-frame-disassembly-count')).toHaveTextContent(
        'Showing 16 of 16 instructions',
      );

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-executed-only'));
      expect(disassemblyRows()).toHaveLength(17);
    });

    it('explains when executed-only filtering matches no instruction', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue([instruction(900, 'JUMPDEST'), instruction(901, 'STOP')]);
      await renderInspector();
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');

      expect(disassemblyRows()).toHaveLength(2);
      expect(disassemblyRows().every(row => !row.hasAttribute('data-executed'))).toBe(true);
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-executed-only'));
      expect(disassemblyRows()).toHaveLength(0);
      expect(within(inspector()).getByTestId('opcode-frame-disassembly-empty')).toHaveTextContent(
        'No executed instructions in this frame at the analyzed step range.',
      );
      expect(
        within(inspector()).queryByTestId('opcode-frame-disassembly-count'),
      ).not.toBeInTheDocument();
    });

    it('renders long step and disassembly lists in chunks of 200 and resets the chunk on frame change', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue(
        Array.from({ length: 450 }, (_, index) =>
          instruction(index * 2, index % 2 === 0 ? 'PUSH1' : 'STOP'),
        ),
      );
      await renderInspector(bigStepsAnalysis());

      expect(stepRows()).toHaveLength(200);
      expect(within(inspector()).getByTestId('opcode-frame-steps-count')).toHaveTextContent(
        'Showing 200 of 450 steps',
      );
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-steps-more'));
      expect(stepRows()).toHaveLength(400);
      expect(within(inspector()).getByTestId('opcode-frame-steps-count')).toHaveTextContent(
        'Showing 400 of 450 steps',
      );
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-steps-more'));
      expect(stepRows()).toHaveLength(450);
      expect(within(inspector()).queryByTestId('opcode-frame-steps-more')).not.toBeInTheDocument();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');
      expect(disassemblyRows()).toHaveLength(200);
      expect(within(inspector()).getByTestId('opcode-frame-disassembly-count')).toHaveTextContent(
        'Showing 200 of 450 instructions',
      );
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-disassembly-more'));
      expect(disassemblyRows()).toHaveLength(400);
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-disassembly-more'));
      expect(disassemblyRows()).toHaveLength(450);
      expect(
        within(inspector()).queryByTestId('opcode-frame-disassembly-more'),
      ).not.toBeInTheDocument();

      selectFrame(1);
      expect(stepRows()).toHaveLength(3);
      selectFrame(0);
      expect(stepRows()).toHaveLength(200);
      expect(within(inspector()).getByTestId('opcode-frame-steps-more')).toBeVisible();
      expect(within(inspector()).getByTestId('opcode-frame-load-code')).toBeVisible();
    });

    it('caveats code read at the latest block and counts repeated executions per pc', async () => {
      const repeated: StructLogStep[] = [
        step(0, 'PUSH1', 500, 3, 1),
        step(0, 'PUSH1', 497, 3, 1),
        step(2, 'STOP', 494, 0, 1),
        step(60, 'JUMPDEST', 490, 1, 1),
      ];
      const base = analysisFixture();
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'latest' });
      disassembleMock.mockReturnValue([
        instruction(0, 'PUSH1', { immediate: '0x80' }),
        instruction(2, 'STOP'),
        instruction(50, 'JUMPDEST'),
      ]);
      await renderInspector({
        ...base,
        totalSteps: repeated.length,
        analyzedSteps: repeated.length,
        steps: repeated,
        frames: [
          {
            ...base.frames[0],
            firstStep: 0,
            lastStep: repeated.length - 1,
            stepCount: repeated.length,
          },
        ],
        failedFrames: [],
        hotPcs: [],
        opcodeGas: [base.opcodeGas[0]],
      });
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');

      expect(within(inspector()).getByTestId('opcode-frame-code-summary')).toHaveTextContent(
        '4 bytes · 3 instructions · current code at the latest block',
      );
      expect(within(inspector()).getByTestId('opcode-frame-code-caveat')).toHaveTextContent(
        /^This node could not serve state at the transaction's block; showing the latest code, which may differ from the bytecode that executed\.$/,
      );
      const rows = disassemblyRows();
      expect(rows[0]).toHaveAttribute('data-pc', '0');
      expect(rows[0]).toHaveTextContent('×2');
      expect(rows[0]).toHaveAttribute('data-executed', 'true');
      expect(rows[1]).toHaveAttribute('data-pc', '2');
      expect(rows[1]).toHaveTextContent('×1');
      expect(rows[2]).toHaveAttribute('data-pc', '50');
      expect(rows[2]).not.toHaveAttribute('data-executed');
    });

    it('explains when the account has no code at the block', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: '0x', at: 'prior-block' });
      await renderInspector();
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));

      expect(await within(inspector()).findByTestId('opcode-frame-no-code')).toHaveTextContent(
        `No bytecode at ${shortAddress(READER)}: the account has no code at this block (precompile, destroyed, or created later).`,
      );
      expect(disassembleMock).not.toHaveBeenCalled();
      expect(within(inspector()).queryByTestId('opcode-frame-disassembly')).not.toBeInTheDocument();
      expect(
        within(inspector()).queryByTestId('opcode-frame-view-disassembly'),
      ).not.toBeInTheDocument();
      expect(within(inspector()).queryByTestId('opcode-frame-load-code')).not.toBeInTheDocument();
      expect(stepRows()).toHaveLength(16);
    });

    it('passes an unknown block number through as null', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'latest' });
      disassembleMock.mockReturnValue(readerInstructions());
      await renderInspector(analysisFixture(), null);
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');

      expect(fetchFrameCodeMock).toHaveBeenCalledWith(CHAIN_ID, READER, null);
    });

    it('reports a failed code read and retries it', async () => {
      fetchFrameCodeMock.mockRejectedValueOnce(new Error('no archive state'));
      fetchFrameCodeMock.mockResolvedValueOnce({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue(readerInstructions());
      await renderInspector();
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));

      expect(await within(inspector()).findByTestId('opcode-frame-code-error')).toHaveTextContent(
        /^Failed to read the frame's code from this RPC\.$/,
      );
      expect(within(inspector()).getByTestId('opcode-frame-code-retry')).toHaveTextContent('Retry');
      expect(within(inspector()).queryByTestId('opcode-frame-load-code')).not.toBeInTheDocument();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-code-retry'));
      expect(await within(inspector()).findByTestId('opcode-frame-code-summary')).toHaveTextContent(
        READER_SUMMARY,
      );
      expect(fetchFrameCodeMock).toHaveBeenCalledTimes(2);
    });

    it('disassembles creation frames from the call-trace init code without an RPC read', async () => {
      const base = analysisFixture();
      const create: OpcodeFrame = {
        ...base.frames[3],
        callType: 'CREATE2',
        to: CHILD,
        input: '0x6080604052',
        label: '#3 CREATE2 0x3333…3333',
      };
      disassembleMock.mockReturnValue([
        instruction(0, 'PUSH1', { immediate: '0x80' }),
        instruction(2, 'PUSH1', { immediate: '0x40' }),
        instruction(4, 'MSTORE'),
      ]);
      await renderInspector({
        ...base,
        frames: [...base.frames.slice(0, 3), create],
        failedFrames: [base.failedFrames[0], { ...base.failedFrames[1], frameLabel: create.label }],
      });
      selectFrame(3);
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));

      expect(fetchFrameCodeMock).not.toHaveBeenCalled();
      expect(fetchFrameSourceMapMock).toHaveBeenCalledWith(CHAIN_ID, CHILD, 'creation');
      expect(disassembleMock).toHaveBeenCalledWith('0x6080604052');
      expect(within(inspector()).getByTestId('opcode-frame-code-summary')).toHaveTextContent(
        '5 bytes · 3 instructions · init code from the call trace',
      );
      expect(within(inspector()).getByTestId('opcode-frame-view-disassembly')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(disassemblyRows()).toHaveLength(3);
      // Frame #3 ran pcs 0, 2 and 4.
      expect(disassemblyRows().map(row => row.getAttribute('data-executed'))).toEqual([
        'true',
        'true',
        'true',
      ]);
    });

    it('points out inferred frames without a target address', async () => {
      const base = analysisFixture();
      const inferred: OpcodeFrame = {
        ...base.frames[3],
        callType: null,
        to: null,
        input: null,
        label: '#3 CALL ?',
      };
      await renderInspector({
        ...base,
        frames: [...base.frames.slice(0, 3), inferred],
        failedFrames: [base.failedFrames[0]],
      });
      selectFrame(3);

      expect(within(inspector()).getByTestId('opcode-frame-no-target')).toHaveTextContent(
        'No target address: call frames could not be aligned with the call tracer, so bytecode cannot be located.',
      );
      expect(within(inspector()).queryByTestId('opcode-frame-load-code')).not.toBeInTheDocument();
      expect(within(inspector()).getByTestId('opcode-frame-load-stack')).toBeVisible();
    });

    it('points out creation frames without init code', async () => {
      const base = analysisFixture();
      const create: OpcodeFrame = {
        ...base.frames[3],
        callType: 'CREATE',
        input: null,
        label: '#3 CREATE 0x3333…3333',
      };
      await renderInspector({
        ...base,
        frames: [...base.frames.slice(0, 3), create],
        failedFrames: [base.failedFrames[0]],
      });
      selectFrame(3);

      expect(within(inspector()).getByTestId('opcode-frame-no-target')).toHaveTextContent(
        'No init code: the call tracer reported this creation frame without its input, so bytecode cannot be located.',
      );
      expect(within(inspector()).queryByTestId('opcode-frame-load-code')).not.toBeInTheDocument();
    });

    it('loads the stack trace for the selected frame and shows top-first stack cells', async () => {
      const pendingStack = deferred<FrameStackTrace>();
      fetchOpcodeStackTraceMock.mockReturnValue(pendingStack.promise);
      await renderInspector();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-stack'));
      expect(fetchOpcodeStackTraceMock).toHaveBeenCalledWith(CHAIN_ID, TX_HASH, 2);
      expect(within(inspector()).getByTestId('opcode-frame-stack-loading')).toHaveTextContent(
        'Fetching stack trace…',
      );
      expect(within(inspector()).queryByTestId('opcode-frame-load-stack')).not.toBeInTheDocument();

      await act(async () => {
        pendingStack.resolve(stackTraceFixture());
      });

      expect(within(inspector()).getByTestId('opcode-frame-stack-loaded')).toHaveTextContent(
        'Stack loaded',
      );
      expect(within(inspector()).queryByTestId('opcode-frame-load-stack')).not.toBeInTheDocument();

      const rows = stepRows();
      expect(rows).toHaveLength(16);
      const cells = within(inspector()).getAllByTestId('opcode-frame-stack-cell');
      expect(cells).toHaveLength(16);
      // Five entries: the cell shows the top three and counts the rest below them.
      expect(cells[0]).toHaveTextContent('0x03 · 0x02 · 0x01 +2');
      expect(cells[0]).toHaveAttribute('title', '0x03\n0x02\n0x01\n0x40\n0x80');
      expect(rows[0]).toContainElement(cells[0]);
      // Empty snapshot.
      expect(cells[1]).toHaveTextContent('—');
      expect(cells[1]).toHaveAttribute('title', 'empty stack');
      // Two entries, top first.
      expect(cells[2]).toHaveTextContent('0x40 · 0x80');
      expect(cells[2]).toHaveAttribute('title', '0x40\n0x80');
      expect(
        within(inspector()).queryByTestId('opcode-frame-stack-truncated'),
      ).not.toBeInTheDocument();
    });

    it('explains unavailable steps in a partial trace and inspects the stack segment once loaded', async () => {
      const base = analysisFixture();
      const trace = stackTraceFixture();
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      fetchOpcodeStackTraceMock.mockResolvedValue({
        ...trace,
        steps: trace.steps.slice(0, 5),
        totalSteps: 25_123,
        truncated: true,
      });
      disassembleMock.mockReturnValue(readerInstructions());
      await renderInspector({
        ...base,
        totalSteps: 25_123,
        analyzedSteps: 20_000,
        partial: true,
        steps: [],
        failedFrames: [base.failedFrames[0]],
      });

      expect(within(inspector()).getByTestId('opcode-frame-steps-unavailable')).toHaveTextContent(
        'Step list is not kept for traces over 200,000 steps; load the stack to inspect the analyzed prefix.',
      );
      expect(stepRows()).toHaveLength(0);

      // Without steps, no instruction is marked as executed.
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');
      expect(disassemblyRows()).toHaveLength(17);
      expect(disassemblyRows().every(row => !row.hasAttribute('data-executed'))).toBe(true);
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-view-executed'));
      expect(within(inspector()).getByTestId('opcode-frame-steps-unavailable')).toBeVisible();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-stack'));
      expect(
        await within(inspector()).findByTestId('opcode-frame-stack-truncated'),
      ).toHaveTextContent(
        'Stack segment capped at 20,000 steps; showing the first 20,000 of 25,123.',
      );
      const rows = stepRows();
      expect(rows).toHaveLength(5);
      expect(rows[0]).toHaveAttribute('data-step-index', '0');
      expect(rows[4]).toHaveAttribute('data-step-index', '4');
      expect(within(inspector()).getByTestId('opcode-frame-steps-count')).toHaveTextContent(
        'Showing 5 of 5 steps',
      );
      expect(within(inspector()).getAllByTestId('opcode-frame-stack-cell')).toHaveLength(5);

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-view-disassembly'));
      expect(disassemblyRows().filter(row => row.hasAttribute('data-executed'))).toHaveLength(5);
    });

    it('explains an unsupported stack trace without a retry', async () => {
      isUnsupportedMock.mockReturnValue(true);
      fetchOpcodeStackTraceMock.mockRejectedValue(new Error('Method not found'));
      await renderInspector();
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-stack'));

      expect(
        await within(inspector()).findByTestId('opcode-frame-stack-unsupported'),
      ).toHaveTextContent(
        'Stack trace not supported by this RPC — debug_traceTransaction with stack snapshots is unavailable.',
      );
      expect(isUnsupportedMock).toHaveBeenCalledWith(expect.any(Error));
      expect(within(inspector()).queryByTestId('opcode-frame-stack-retry')).not.toBeInTheDocument();
    });

    it('reports a stack timeout with the request budget and retries', async () => {
      fetchOpcodeStackTraceMock.mockRejectedValueOnce(
        new TimeoutError('Stack trace timed out after 20000ms'),
      );
      fetchOpcodeStackTraceMock.mockResolvedValueOnce(stackTraceFixture());
      await renderInspector();
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-stack'));

      expect(await within(inspector()).findByTestId('opcode-frame-stack-error')).toHaveTextContent(
        'This RPC did not return a stack trace within 20 seconds.',
      );
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-stack-retry'));

      expect(await within(inspector()).findByTestId('opcode-frame-stack-loaded')).toHaveTextContent(
        'Stack loaded',
      );
      expect(fetchOpcodeStackTraceMock).toHaveBeenCalledTimes(2);
      expect(fetchOpcodeStackTraceMock).toHaveBeenNthCalledWith(2, CHAIN_ID, TX_HASH, 2);
    });

    it('reports other stack failures and retries', async () => {
      fetchOpcodeStackTraceMock.mockRejectedValueOnce(new Error('gateway timeout'));
      fetchOpcodeStackTraceMock.mockResolvedValueOnce(stackTraceFixture());
      await renderInspector();
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-stack'));

      expect(await within(inspector()).findByTestId('opcode-frame-stack-error')).toHaveTextContent(
        'Failed to fetch the stack trace from this RPC.',
      );
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-stack-retry'));

      expect(await within(inspector()).findByTestId('opcode-frame-stack-loaded')).toBeVisible();
    });

    it('resets per-frame state and discards late results when another frame is selected', async () => {
      const lateStack = deferred<FrameStackTrace>();
      const lateCode = deferred<FrameCode>();
      fetchOpcodeStackTraceMock.mockReturnValueOnce(lateStack.promise);
      fetchFrameCodeMock.mockReturnValueOnce(lateCode.promise);
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue(readerInstructions());
      await renderInspector();

      // Frame #2: start both loads, then switch to frame #3 before either resolves.
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-stack'));
      selectFrame(3);

      expect(screen.getByTestId('opcode-frame-select')).toHaveValue('3');
      expect(within(inspector()).getByTestId('opcode-frame-load-code')).toBeVisible();
      expect(within(inspector()).getByTestId('opcode-frame-load-stack')).toBeVisible();
      expect(
        within(inspector()).queryByTestId('opcode-frame-code-loading'),
      ).not.toBeInTheDocument();
      expect(
        within(inspector()).queryByTestId('opcode-frame-stack-loading'),
      ).not.toBeInTheDocument();
      expect(
        within(inspector()).queryByTestId('opcode-frame-view-disassembly'),
      ).not.toBeInTheDocument();
      expect(stepRows()).toHaveLength(3);
      expect(stepRows()[0]).toHaveAttribute('data-step-index', '0');

      await act(async () => {
        lateCode.resolve({ code: READER_CODE, at: 'prior-block' });
        lateStack.resolve(stackTraceFixture());
      });
      expect(
        within(inspector()).queryByTestId('opcode-frame-code-summary'),
      ).not.toBeInTheDocument();
      expect(
        within(inspector()).queryByTestId('opcode-frame-stack-loaded'),
      ).not.toBeInTheDocument();
      expect(within(inspector()).queryByTestId('opcode-frame-stack-cell')).not.toBeInTheDocument();
      expect(stepRows()).toHaveLength(3);

      // A loaded disassembly view also resets when the frame changes.
      selectFrame(2);
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');
      selectFrame(3);
      expect(within(inspector()).queryByTestId('opcode-frame-disassembly')).not.toBeInTheDocument();
      expect(
        within(inspector()).queryByTestId('opcode-frame-view-disassembly'),
      ).not.toBeInTheDocument();
      expect(stepRows()).toHaveLength(3);
    });

    it('loads the runtime source map and shows source lines in disassembly and executed steps', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue(readerInstructions());
      const sourceMap = {
        sourceMap: Array.from({ length: 17 }, () => '0:17:0').join(';'),
        sourceIds: { 'src/Reader.sol': 0 },
        sources: {
          'src/Reader.sol':
            'contract Reader {\n  function read() external {\n    revert();\n  }\n}\n',
        },
      };
      fetchFrameSourceMapMock.mockResolvedValue(sourceMap);
      await renderInspector();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');

      expect(fetchFrameSourceMapMock).toHaveBeenCalledWith(CHAIN_ID, READER, 'runtime');
      expect(within(inspector()).queryByTestId('opcode-frame-source-map-error')).not.toBeInTheDocument();
      expect(within(inspector()).queryByTestId('opcode-frame-source-map-unavailable')).not.toBeInTheDocument();
      const sourceCells = await within(inspector()).findAllByTestId('opcode-frame-source-location');
      expect(sourceCells).toHaveLength(17);
      const firstRowCell = within(disassemblyRows()[0]).getByTestId('opcode-frame-source-location');
      expect(firstRowCell).toHaveTextContent('Reader.sol:1');
      expect(firstRowCell).toHaveAttribute('data-source-file', 'src/Reader.sol');
      expect(firstRowCell).toHaveAttribute('data-source-line', '1');
      expect(firstRowCell).toHaveAttribute('title', 'src/Reader.sol:1:1\ncontract Reader {');

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-view-executed'));
      const executedRows = stepRows();
      expect(executedRows).toHaveLength(16);
      const rowAtPc12 = executedRows.find(row => row.textContent?.includes('pc 12'));
      expect(rowAtPc12).toBeDefined();
      expect(
        within(rowAtPc12 as HTMLElement).getByTestId('opcode-frame-source-location'),
      ).toHaveTextContent('Reader.sol:1');
    });

    it('shows an honest unavailable note when no source map is stored', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue(readerInstructions());
      fetchFrameSourceMapMock.mockResolvedValue(null);
      await renderInspector();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');

      expect(
        await within(inspector()).findByTestId('opcode-frame-source-map-unavailable'),
      ).toHaveTextContent(
        'No source map is available for this contract — source locations come from Sourcify-verified or locally compiled contracts.',
      );
      expect(within(inspector()).queryAllByTestId('opcode-frame-source-location')).toHaveLength(0);
    });

    it('reports a source-map timeout with the budget and retries', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue(readerInstructions());
      fetchFrameSourceMapMock.mockRejectedValueOnce(
        new TimeoutError('Frame source map timed out after 20000ms'),
      );
      await renderInspector();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');

      expect(
        await within(inspector()).findByTestId('opcode-frame-source-map-error'),
      ).toHaveTextContent('The explorer API did not return a source map within 20 seconds.');
      fetchFrameSourceMapMock.mockResolvedValueOnce({
        sourceMap: Array.from({ length: 17 }, () => '0:17:0').join(';'),
        sourceIds: { 'src/Reader.sol': 0 },
        sources: { 'src/Reader.sol': 'contract Reader {}\n' },
      });
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-source-map-retry'));
      await within(inspector()).findAllByTestId('opcode-frame-source-location');
      expect(fetchFrameSourceMapMock).toHaveBeenCalledTimes(2);
    });

    it('names the backend as offline when the source-map endpoint is unreachable', async () => {
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue(readerInstructions());
      fetchFrameSourceMapMock.mockRejectedValueOnce(
        new ApiError('Backend not connected — indexed data unavailable', 0),
      );
      await renderInspector();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');

      expect(
        await within(inspector()).findByTestId('opcode-frame-source-map-error'),
      ).toHaveTextContent(
        'Source map needs the explorer API — the backend is not connected.',
      );
    });

    it('explains an unreachable backend and unmapped instructions with a latest-code caveat', async () => {
      fetchFrameCodeMock.mockResolvedValueOnce({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue([instruction(0, 'PUSH1', { immediate: '0x80' })]);
      fetchFrameSourceMapMock.mockRejectedValueOnce(new Error('offline'));
      await renderInspector();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');
      expect(
        await within(inspector()).findByTestId('opcode-frame-source-map-error'),
      ).toHaveTextContent('Failed to load the source map from the explorer API.');

      // Second attempt: latest code plus a source map whose only entry is generated (-1).
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'latest' });
      fetchFrameSourceMapMock.mockResolvedValue({
        sourceMap: '-1:-1:-1',
        sourceIds: { 'src/Reader.sol': 0 },
        sources: { 'src/Reader.sol': 'contract Reader {}\n' },
      });
      selectFrame(0);
      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');
      expect(
        await within(inspector()).findByTestId('opcode-frame-source-map-unmapped'),
      ).toHaveTextContent(
        'Source map loaded, but none of these instructions map to a source line.',
      );
      expect(
        within(inspector()).getByTestId('opcode-frame-source-map-latest-caveat'),
      ).toHaveTextContent(
        'Source map comes from the stored contract source; code was read at the latest block, so lines may not match.',
      );
      expect(within(inspector()).queryAllByTestId('opcode-frame-source-location')).toHaveLength(0);
    });

    it('discards a late source-map result after switching frames', async () => {
      const late = deferred<{
        sourceMap: string;
        sourceIds: Record<string, number>;
        sources: Record<string, string>;
      }>();
      fetchFrameCodeMock.mockResolvedValue({ code: READER_CODE, at: 'prior-block' });
      disassembleMock.mockReturnValue(readerInstructions());
      fetchFrameSourceMapMock.mockReturnValueOnce(late.promise);
      await renderInspector();

      fireEvent.click(within(inspector()).getByTestId('opcode-frame-load-code'));
      await within(inspector()).findByTestId('opcode-frame-disassembly');
      selectFrame(3);
      await act(async () => {
        late.resolve({
          sourceMap: Array.from({ length: 17 }, () => '0:17:0').join(';'),
          sourceIds: { 'src/Reader.sol': 0 },
          sources: { 'src/Reader.sol': 'contract Reader {}\n' },
        });
      });
      expect(within(inspector()).queryByTestId('opcode-frame-disassembly')).not.toBeInTheDocument();
      expect(within(inspector()).queryAllByTestId('opcode-frame-source-location')).toHaveLength(0);
    });
  });
});
