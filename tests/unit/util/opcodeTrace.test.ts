import { describe, expect, it } from 'vitest';

import {
  FRAME_STACK_MAX_STEPS,
  HOT_PC_LIMIT,
  OPCODE_TRACE_MAX_STEPS,
  analyzeOpcodeTrace,
  extractFrameStackTrace,
  normalizeStructLogTrace,
  type OpcodeTraceAnalysis,
  type StructLogStep,
} from '@/util/opcodeTrace';
import { normalizeCallTrace, type CallTraceNode } from '@/util/traceFormat';

const step = (pc: number, op: string, gas: number, gasCost: number, depth = 1): StructLogStep => ({
  pc,
  op,
  gas,
  gasCost,
  depth,
});

const rawTrace = (steps: readonly StructLogStep[], extra: Record<string, unknown> = {}) => ({
  failed: false,
  gas: 64_656,
  returnValue: '0x',
  structLogs: steps,
  ...extra,
});

const SENDER = '0x1111111111111111111111111111111111111111';
const ROOT_TO = '0x5fbd6a0b7a4e1c2d3e4f5a6b7c8d9e0f1a2b0aa3';
const CHILD_TO = '0xa16e02e8f5b5d2be00000000000000000000c0de';
const EOA_TO = '0xbeef000000000000000000000000000000001234';
const GRAND_TO = '0x7777777777777777777777777777777777777777';

const SEL_A = `0x12345678${'00'.repeat(32)}`;
const SEL_B = `0xabcdef01${'00'.repeat(32)}`;
const SEL_C = `0xdeadbeef${'00'.repeat(32)}`;

type RawCallInput = {
  type: string;
  to?: string | null;
  input?: string;
  gas?: number;
  gasUsed?: number;
  error?: string;
  revertReason?: string;
  calls?: readonly RawCallInput[];
};

const rawCall = (call: RawCallInput): Record<string, unknown> => ({
  type: call.type,
  from: SENDER,
  to: call.to === undefined ? ROOT_TO : call.to,
  value: '0x0',
  gas: `0x${(call.gas ?? 0).toString(16)}`,
  gasUsed: `0x${(call.gasUsed ?? 0).toString(16)}`,
  input: call.input ?? '0x',
  output: '0x',
  ...(call.error === undefined ? {} : { error: call.error }),
  ...(call.revertReason === undefined ? {} : { revertReason: call.revertReason }),
  ...(call.calls === undefined ? {} : { calls: call.calls.map(rawCall) }),
});

const tree = (root: RawCallInput): CallTraceNode => {
  const node = normalizeCallTrace(rawCall(root));
  if (node === null) throw new Error('call trace fixture did not normalize');
  return node;
};

// Real probe topology: root with children [CALL EOA (code-less), CALL with steps,
// STATICCALL failing with REVERT, CALL with steps].
const probeRaw = (topFailed = false, returnValue = '0x') =>
  rawTrace(
    [
      step(0, 'PUSH1', 100_000, 3),
      step(2, 'PUSH1', 99_997, 3),
      step(4, 'CALL', 99_994, 62_791),
      step(5, 'ISZERO', 37_203, 3),
      step(6, 'PUSH1', 37_200, 3),
      step(7, 'PUSH32', 37_197, 3),
      step(40, 'CALL', 37_194, 25_584),
      step(0, 'PUSH1', 25_484, 3, 2),
      step(2, 'PUSH1', 25_481, 3, 2),
      step(4, 'SSTORE', 25_478, 22_100, 2),
      step(5, 'STOP', 3_378, 0, 2),
      step(41, 'PUSH1', 36_000, 3),
      step(43, 'STATICCALL', 35_997, 470),
      step(0, 'PUSH1', 420, 3, 2),
      step(2, 'PUSH1', 417, 3, 2),
      step(156, 'REVERT', 414, 0, 2),
      step(44, 'CALL', 35_527, 430),
      step(0, 'JUMPDEST', 400, 1, 2),
      step(1, 'STOP', 399, 0, 2),
      step(45, 'STOP', 35_097, 0),
    ],
    { failed: topFailed, returnValue },
  );

const probeTree = (eoaError?: string): CallTraceNode =>
  tree({
    type: 'CALL',
    input: SEL_A,
    gas: 100_000,
    gasUsed: 64_656,
    calls: [
      {
        type: 'CALL',
        to: EOA_TO,
        gas: 28_491,
        gasUsed: 0,
        ...(eoaError === undefined ? {} : { error: eoaError }),
      },
      { type: 'CALL', to: CHILD_TO, input: SEL_B, gas: 25_484, gasUsed: 22_106 },
      {
        type: 'STATICCALL',
        to: CHILD_TO,
        input: SEL_C,
        gas: 420,
        gasUsed: 6,
        error: 'execution reverted',
      },
      { type: 'CALL', to: GRAND_TO, gas: 400, gasUsed: 1 },
    ],
  });

const frameCore = (analysis: OpcodeTraceAnalysis) =>
  analysis.frames.map(frame => ({
    index: frame.index,
    callType: frame.callType,
    label: frame.label,
    depth: frame.depth,
    firstStep: frame.firstStep,
    lastStep: frame.lastStep,
    firstPc: frame.firstPc,
    lastPc: frame.lastPc,
    stepCount: frame.stepCount,
    gas: frame.gas,
    failed: frame.failed,
  }));

const opcodeRows = (analysis: OpcodeTraceAnalysis) =>
  analysis.opcodeGas.map(row => [row.op, row.category, row.count, row.gas]);

const hotRows = (analysis: OpcodeTraceAnalysis) =>
  analysis.hotPcs.map(row => [row.frameIndex, row.pc, row.op, row.gas, row.count]);

const mustAnalyze = (raw: unknown, callTrace: CallTraceNode | null): OpcodeTraceAnalysis => {
  const analysis = analyzeOpcodeTrace(raw, callTrace);
  if (analysis === null) throw new Error('expected an opcode trace analysis');
  return analysis;
};

describe('normalizeStructLogTrace', () => {
  it('returns null for non-records and results without a structLogs array', () => {
    const malformed: unknown[] = [
      null,
      undefined,
      42,
      'trace',
      [],
      {},
      { structLogs: null },
      { structLogs: 'nope' },
      { structLogs: { 0: { pc: 0, op: 'STOP', gas: 1, gasCost: 0, depth: 1 } } },
      [{ pc: 0, op: 'STOP', gas: 1, gasCost: 0, depth: 1 }],
    ];
    for (const raw of malformed) expect(normalizeStructLogTrace(raw)).toBeNull();
  });

  it('keeps valid steps in order and drops unknown step fields', () => {
    const trace = normalizeStructLogTrace({
      failed: true,
      gas: 1234,
      returnValue: '0xdead',
      structLogs: [
        { pc: 0, op: 'PUSH1', gas: 100, gasCost: 3, depth: 1, refund: 0, stack: [] },
        { pc: 2, op: 'STOP', gas: 97, gasCost: 0, depth: 1 },
      ],
    });
    expect(trace).toEqual({
      steps: [
        { pc: 0, op: 'PUSH1', gas: 100, gasCost: 3, depth: 1 },
        { pc: 2, op: 'STOP', gas: 97, gasCost: 0, depth: 1 },
      ],
      failed: true,
      returnValue: '0xdead',
      gasUsed: 1234,
    });
  });

  it('skips malformed step entries', () => {
    const valid = { pc: 9, op: 'STOP', gas: 10, gasCost: 0, depth: 1 };
    const trace = normalizeStructLogTrace({
      structLogs: [
        null,
        'step',
        7,
        [],
        {},
        { pc: -1, op: 'STOP', gas: 10, gasCost: 0, depth: 1 },
        { pc: Number.NaN, op: 'STOP', gas: 10, gasCost: 0, depth: 1 },
        { pc: 0, op: 'STOP', gas: Number.POSITIVE_INFINITY, gasCost: 0, depth: 1 },
        { pc: 0, op: 'STOP', gas: 10, gasCost: -2, depth: 1 },
        { pc: 0, op: 'STOP', gas: 10, gasCost: '3', depth: 1 },
        { pc: 0, op: 'STOP', gas: 10, gasCost: 0, depth: 0 },
        { pc: 0, op: 'STOP', gas: 10, gasCost: 0, depth: -1 },
        { pc: 0, op: 'STOP', gas: 10, gasCost: 0 },
        { pc: 0, op: '', gas: 10, gasCost: 0, depth: 1 },
        { pc: 0, op: 5, gas: 10, gasCost: 0, depth: 1 },
        valid,
      ],
    });
    expect(trace?.steps).toEqual([{ pc: 9, op: 'STOP', gas: 10, gasCost: 0, depth: 1 }]);
  });

  it('accepts an empty structLogs array and coerces missing top-level fields', () => {
    expect(normalizeStructLogTrace({ structLogs: [] })).toEqual({
      steps: [],
      failed: false,
      returnValue: null,
      gasUsed: null,
    });
  });

  it('only treats a strict true as failed and a finite non-negative gas as gasUsed', () => {
    const structLogs = [{ pc: 0, op: 'STOP', gas: 1, gasCost: 0, depth: 1 }];
    expect(normalizeStructLogTrace({ structLogs, failed: 1, gas: -1, returnValue: 7 })).toEqual({
      steps: [{ pc: 0, op: 'STOP', gas: 1, gasCost: 0, depth: 1 }],
      failed: false,
      returnValue: null,
      gasUsed: null,
    });
    expect(normalizeStructLogTrace({ structLogs, failed: 'true', gas: '50' })?.gasUsed).toBeNull();
    expect(normalizeStructLogTrace({ structLogs, gas: 0 })?.gasUsed).toBe(0);
  });
});

describe('analyzeOpcodeTrace', () => {
  it('returns null when the trace cannot be normalized', () => {
    expect(analyzeOpcodeTrace(null, null)).toBeNull();
    expect(analyzeOpcodeTrace({ structLogs: 'nope' }, probeTree())).toBeNull();
    expect(analyzeOpcodeTrace(undefined, null)).toBeNull();
  });

  it('excludes the gas forwarded to a callee from the CALL step own gas', () => {
    const raw = rawTrace([
      step(0, 'PUSH1', 26_000, 3),
      step(2, 'CALL', 25_988, 25_584),
      step(0, 'PUSH1', 25_484, 3, 2),
      step(2, 'STOP', 25_481, 0, 2),
      step(3, 'STOP', 400, 0),
    ]);
    const callTrace = tree({
      type: 'CALL',
      calls: [{ type: 'CALL', to: CHILD_TO, gas: 25_484, gasUsed: 25_484 }],
    });
    const analysis = mustAnalyze(raw, callTrace);
    expect(frameCore(analysis)).toEqual([
      {
        index: 0,
        callType: 'CALL',
        label: `#0 CALL 0x5fbd…0aa3`,
        depth: 1,
        firstStep: 0,
        lastStep: 4,
        firstPc: 0,
        lastPc: 3,
        stepCount: 3,
        gas: 103,
        failed: false,
      },
      {
        index: 1,
        callType: 'CALL',
        label: '#1 CALL 0xa16e…c0de',
        depth: 2,
        firstStep: 2,
        lastStep: 3,
        firstPc: 0,
        lastPc: 2,
        stepCount: 2,
        gas: 3,
        failed: false,
      },
    ]);
    expect(analysis.opcodeGas.map(row => [row.op, row.gas])).toEqual([
      ['CALL', 100],
      ['PUSH1', 6],
      ['STOP', 0],
    ]);
    expect(analysis.totalGas).toBe(106);
  });

  it('aggregates own gas per opcode with sorted shares', () => {
    const analysis = mustAnalyze(probeRaw(), probeTree());
    expect(analysis.totalSteps).toBe(20);
    expect(analysis.analyzedSteps).toBe(20);
    expect(analysis.partial).toBe(false);
    expect(analysis.steps).toHaveLength(20);
    expect(analysis.callTracerAvailable).toBe(true);
    expect(analysis.failed).toBe(false);
    expect(analysis.returnValue).toBe('0x');
    expect(analysis.gasUsed).toBe(64_656);
    expect(analysis.totalGas).toBe(56_611);
    expect(opcodeRows(analysis)).toEqual([
      ['CALL', 'call', 3, 34_430],
      ['SSTORE', 'storage', 1, 22_100],
      ['STATICCALL', 'call', 1, 50],
      ['PUSH1', 'push', 8, 24],
      ['ISZERO', 'comparison', 1, 3],
      ['PUSH32', 'push', 1, 3],
      ['JUMPDEST', 'control', 1, 1],
      ['STOP', 'control', 3, 0],
      ['REVERT', 'control', 1, 0],
    ]);
    const shareSum = analysis.opcodeGas.reduce((sum, row) => sum + row.share, 0);
    expect(shareSum).toBeCloseTo(1, 10);
    expect(analysis.opcodeGas[0].share).toBeCloseTo(34_430 / 56_611, 12);
    expect(analysis.steps[0]).toEqual({ pc: 0, op: 'PUSH1', gas: 100_000, gasCost: 3, depth: 1 });
    expect(analysis.steps[15]).toEqual({
      pc: 156,
      op: 'REVERT',
      gas: 414,
      gasCost: 0,
      depth: 2,
    });
  });

  it('aligns frames with the call tracer and keeps code-less calls as empty frames', () => {
    const analysis = mustAnalyze(probeRaw(), probeTree());
    expect(frameCore(analysis)).toEqual([
      {
        index: 0,
        callType: 'CALL',
        label: '#0 CALL 0x5fbd…0aa3 0x12345678',
        depth: 1,
        firstStep: 0,
        lastStep: 19,
        firstPc: 0,
        lastPc: 45,
        stepCount: 11,
        gas: 34_498,
        failed: false,
      },
      {
        index: 1,
        callType: 'CALL',
        label: '#1 CALL 0xbeef…1234',
        depth: null,
        firstStep: null,
        lastStep: null,
        firstPc: null,
        lastPc: null,
        stepCount: 0,
        gas: 0,
        failed: false,
      },
      {
        index: 2,
        callType: 'CALL',
        label: '#2 CALL 0xa16e…c0de 0xabcdef01',
        depth: 2,
        firstStep: 7,
        lastStep: 10,
        firstPc: 0,
        lastPc: 5,
        stepCount: 4,
        gas: 22_106,
        failed: false,
      },
      {
        index: 3,
        callType: 'STATICCALL',
        label: '#3 STATICCALL 0xa16e…c0de 0xdeadbeef',
        depth: 2,
        firstStep: 13,
        lastStep: 15,
        firstPc: 0,
        lastPc: 156,
        stepCount: 3,
        gas: 6,
        failed: true,
      },
      {
        index: 4,
        callType: 'CALL',
        label: '#4 CALL 0x7777…7777',
        depth: 2,
        firstStep: 17,
        lastStep: 18,
        firstPc: 0,
        lastPc: 1,
        stepCount: 2,
        gas: 1,
        failed: false,
      },
    ]);
    expect(analysis.frames[0]).toMatchObject({
      from: SENDER,
      to: ROOT_TO,
      selector: '0x12345678',
      error: null,
      revertReason: null,
    });
    expect(analysis.frames[2]).toMatchObject({
      to: CHILD_TO,
      selector: '0xabcdef01',
      error: null,
    });
    expect(analysis.frames[3]).toMatchObject({
      selector: '0xdeadbeef',
      error: 'execution reverted',
      revertReason: null,
    });
    expect(analysis.failedFrames).toEqual([
      {
        frameIndex: 3,
        frameLabel: '#3 STATICCALL 0xa16e…c0de 0xdeadbeef',
        error: 'execution reverted',
        revertReason: null,
        pc: 156,
        op: 'REVERT',
        stepIndex: 15,
        fromLastStep: false,
      },
    ]);
  });

  it('groups hot pcs by frame and pc, orders ties and keeps the top rows', () => {
    const analysis = mustAnalyze(probeRaw(), probeTree());
    expect(HOT_PC_LIMIT).toBe(10);
    expect(analysis.hotPcs).toHaveLength(10);
    expect(hotRows(analysis)).toEqual([
      [0, 4, 'CALL', 34_300, 1],
      [2, 4, 'SSTORE', 22_100, 1],
      [0, 40, 'CALL', 100, 1],
      [0, 43, 'STATICCALL', 50, 1],
      [0, 44, 'CALL', 30, 1],
      [0, 0, 'PUSH1', 3, 1],
      [2, 0, 'PUSH1', 3, 1],
      [3, 0, 'PUSH1', 3, 1],
      [0, 2, 'PUSH1', 3, 1],
      [2, 2, 'PUSH1', 3, 1],
    ]);
    expect(analysis.hotPcs[0].frameLabel).toBe('#0 CALL 0x5fbd…0aa3 0x12345678');
    expect(analysis.hotPcs[1].frameLabel).toBe('#2 CALL 0xa16e…c0de 0xabcdef01');
    expect(analysis.hotPcs[0].share).toBeCloseTo(34_300 / 56_611, 12);
    for (let i = 1; i < analysis.hotPcs.length; i += 1) {
      expect(analysis.hotPcs[i - 1].gas).toBeGreaterThanOrEqual(analysis.hotPcs[i].gas);
    }
  });

  it('reports a failed code-less call without a pc', () => {
    const analysis = mustAnalyze(probeRaw(), probeTree('insufficient funds'));
    expect(analysis.frames[1]).toMatchObject({ failed: true, error: 'insufficient funds' });
    expect(analysis.failedFrames).toEqual([
      {
        frameIndex: 1,
        frameLabel: '#1 CALL 0xbeef…1234',
        error: 'insufficient funds',
        revertReason: null,
        pc: null,
        op: null,
        stepIndex: null,
        fromLastStep: false,
      },
      {
        frameIndex: 3,
        frameLabel: '#3 STATICCALL 0xa16e…c0de 0xdeadbeef',
        error: 'execution reverted',
        revertReason: null,
        pc: 156,
        op: 'REVERT',
        stepIndex: 15,
        fromLastStep: false,
      },
    ]);
  });

  it('marks a frame failed when only a revert reason is set', () => {
    const raw = rawTrace([
      step(0, 'PUSH1', 1_000, 3),
      step(2, 'CALL', 997, 300),
      step(0, 'PUSH1', 100, 3, 2),
      step(1, 'REVERT', 97, 0, 2),
      step(3, 'STOP', 500, 0),
    ]);
    const callTrace = tree({
      type: 'CALL',
      calls: [
        {
          type: 'CALL',
          to: CHILD_TO,
          gas: 100,
          gasUsed: 3,
          revertReason: 'execution reverted: nope',
        },
      ],
    });
    const analysis = mustAnalyze(raw, callTrace);
    expect(analysis.failedFrames).toEqual([
      {
        frameIndex: 1,
        frameLabel: '#1 CALL 0xa16e…c0de',
        error: null,
        revertReason: 'execution reverted: nope',
        pc: 1,
        op: 'REVERT',
        stepIndex: 3,
        fromLastStep: false,
      },
    ]);
    expect(analysis.frames[0].failed).toBe(false);
  });

  it('tracks a depth-3 nest across subcall gaps', () => {
    const raw = rawTrace([
      step(0, 'PUSH1', 10_000, 3),
      step(2, 'CALL', 9_997, 900),
      step(0, 'PUSH1', 800, 3, 2),
      step(2, 'DELEGATECALL', 797, 700, 2),
      step(0, 'PUSH1', 600, 3, 3),
      step(2, 'STOP', 597, 0, 3),
      step(3, 'STOP', 300, 0, 2),
      step(3, 'STOP', 200, 0),
    ]);
    const callTrace = tree({
      type: 'CALL',
      calls: [
        {
          type: 'CALL',
          to: GRAND_TO,
          calls: [{ type: 'DELEGATECALL', to: CHILD_TO }],
        },
      ],
    });
    const analysis = mustAnalyze(raw, callTrace);
    expect(frameCore(analysis)).toEqual([
      {
        index: 0,
        callType: 'CALL',
        label: '#0 CALL 0x5fbd…0aa3',
        depth: 1,
        firstStep: 0,
        lastStep: 7,
        firstPc: 0,
        lastPc: 3,
        stepCount: 3,
        gas: 103,
        failed: false,
      },
      {
        index: 1,
        callType: 'CALL',
        label: '#1 CALL 0x7777…7777',
        depth: 2,
        firstStep: 2,
        lastStep: 6,
        firstPc: 0,
        lastPc: 3,
        stepCount: 3,
        gas: 103,
        failed: false,
      },
      {
        index: 2,
        callType: 'DELEGATECALL',
        label: '#2 DELEGATECALL 0xa16e…c0de',
        depth: 3,
        firstStep: 4,
        lastStep: 5,
        firstPc: 0,
        lastPc: 2,
        stepCount: 2,
        gas: 3,
        failed: false,
      },
    ]);
    expect(analysis.totalGas).toBe(209);
    expect(analysis.failedFrames).toEqual([]);
  });

  it('infers frames from depth without a call tracer and marks REVERT-ended frames failed', () => {
    const analysis = mustAnalyze(probeRaw(), null);
    expect(analysis.callTracerAvailable).toBe(false);
    expect(frameCore(analysis)).toEqual([
      {
        index: 0,
        callType: null,
        label: '#0 depth 1 frame',
        depth: 1,
        firstStep: 0,
        lastStep: 19,
        firstPc: 0,
        lastPc: 45,
        stepCount: 11,
        gas: 62_989,
        failed: false,
      },
      {
        index: 1,
        callType: null,
        label: '#1 depth 2 frame',
        depth: 2,
        firstStep: 7,
        lastStep: 10,
        firstPc: 0,
        lastPc: 5,
        stepCount: 4,
        gas: 22_106,
        failed: false,
      },
      {
        index: 2,
        callType: null,
        label: '#2 depth 2 frame',
        depth: 2,
        firstStep: 13,
        lastStep: 15,
        firstPc: 0,
        lastPc: 156,
        stepCount: 3,
        gas: 6,
        failed: true,
      },
      {
        index: 3,
        callType: null,
        label: '#3 depth 2 frame',
        depth: 2,
        firstStep: 17,
        lastStep: 18,
        firstPc: 0,
        lastPc: 1,
        stepCount: 2,
        gas: 1,
        failed: false,
      },
    ]);
    expect(analysis.frames[0]).toMatchObject({
      from: null,
      to: null,
      selector: null,
      error: null,
      revertReason: null,
    });
    expect(analysis.failedFrames).toEqual([
      {
        frameIndex: 2,
        frameLabel: '#2 depth 2 frame',
        error: null,
        revertReason: null,
        pc: 156,
        op: 'REVERT',
        stepIndex: 15,
        fromLastStep: false,
      },
    ]);
    expect(analysis.totalGas).toBe(85_102);
    expect(analysis.opcodeGas[0]).toMatchObject({ op: 'CALL', count: 3, gas: 62_921 });
  });

  it('marks the root frame failed from the top-level flag when no frame reverted', () => {
    const raw = rawTrace([step(0, 'PUSH1', 100, 3), step(1, 'STOP', 97, 0)], {
      failed: true,
      returnValue: '0x08c379a0',
    });
    const analysis = mustAnalyze(raw, null);
    expect(analysis.failed).toBe(true);
    expect(analysis.returnValue).toBe('0x08c379a0');
    expect(analysis.frames[0].failed).toBe(true);
    expect(analysis.failedFrames).toEqual([
      {
        frameIndex: 0,
        frameLabel: '#0 depth 1 frame',
        error: null,
        revertReason: null,
        pc: 1,
        op: 'STOP',
        stepIndex: 1,
        fromLastStep: true,
      },
    ]);
  });

  it('prefers the REVERT step over the top-level flag for the root frame', () => {
    const raw = rawTrace([step(0, 'PUSH1', 100, 3), step(4, 'REVERT', 97, 0)], {
      failed: true,
    });
    const analysis = mustAnalyze(raw, null);
    expect(analysis.failedFrames).toEqual([
      {
        frameIndex: 0,
        frameLabel: '#0 depth 1 frame',
        error: null,
        revertReason: null,
        pc: 4,
        op: 'REVERT',
        stepIndex: 1,
        fromLastStep: false,
      },
    ]);
  });

  it('marks the root failed when the transaction failed after a caught child revert', () => {
    const raw = rawTrace(
      [
        step(0, 'CALL', 1_000, 400),
        step(4, 'REVERT', 600, 0, 2),
        step(6, 'SSTORE', 500, 200),
        step(9, 'STOP', 300, 0),
      ],
      { failed: true },
    );
    const callTrace = tree({
      type: 'CALL',
      calls: [{ type: 'CALL', to: CHILD_TO, gas: 600, gasUsed: 600, error: 'execution reverted' }],
    });
    const analysis = mustAnalyze(raw, callTrace);
    expect(analysis.frames[0].failed).toBe(true);
    expect(analysis.failedFrames.map(frame => frame.frameIndex)).toEqual([0, 1]);
    const rootFailure = analysis.failedFrames[0];
    expect(rootFailure.pc).toBe(9);
    expect(rootFailure.op).toBe('STOP');
    expect(rootFailure.fromLastStep).toBe(true);
  });

  it('falls back to the last executed step for a failure without a REVERT step', () => {
    const raw = rawTrace([
      step(0, 'PUSH1', 1_000, 3),
      step(2, 'CALL', 997, 400),
      step(0, 'SSTORE', 300, 200, 2),
      step(1, 'POP', 100, 2, 2),
      step(3, 'STOP', 500, 0),
    ]);
    const callTrace = tree({
      type: 'CALL',
      calls: [{ type: 'CALL', to: CHILD_TO, gas: 300, gasUsed: 202, error: 'out of gas' }],
    });
    const analysis = mustAnalyze(raw, callTrace);
    expect(analysis.frames[0].failed).toBe(false);
    expect(analysis.frames[1]).toMatchObject({
      failed: true,
      error: 'out of gas',
      gas: 202,
      stepCount: 2,
    });
    expect(analysis.failedFrames).toEqual([
      {
        frameIndex: 1,
        frameLabel: '#1 CALL 0xa16e…c0de',
        error: 'out of gas',
        revertReason: null,
        pc: 1,
        op: 'POP',
        stepIndex: 3,
        fromLastStep: true,
      },
    ]);
  });

  it('invents depth frames when the call tracer has no matching child', () => {
    const raw = rawTrace([
      step(0, 'STATICCALL', 1_000, 500),
      step(0, 'PUSH1', 450, 3, 2),
      step(1, 'STOP', 447, 0, 2),
      step(1, 'CALL', 600, 400),
      step(0, 'PUSH1', 350, 3, 2),
      step(1, 'STOP', 347, 0, 2),
      step(2, 'STOP', 200, 0),
    ]);
    const callTrace = tree({
      type: 'CALL',
      calls: [
        { type: 'CALL', to: EOA_TO },
        { type: 'STATICCALL', to: CHILD_TO },
      ],
    });
    const analysis = mustAnalyze(raw, callTrace);
    expect(analysis.callTracerAvailable).toBe(true);
    expect(frameCore(analysis)).toEqual([
      {
        index: 0,
        callType: 'CALL',
        label: '#0 CALL 0x5fbd…0aa3',
        depth: 1,
        firstStep: 0,
        lastStep: 6,
        firstPc: 0,
        lastPc: 2,
        stepCount: 3,
        gas: 100,
        failed: false,
      },
      {
        index: 1,
        callType: 'CALL',
        label: '#1 CALL 0xbeef…1234',
        depth: null,
        firstStep: null,
        lastStep: null,
        firstPc: null,
        lastPc: null,
        stepCount: 0,
        gas: 0,
        failed: false,
      },
      {
        index: 2,
        callType: 'STATICCALL',
        label: '#2 STATICCALL 0xa16e…c0de',
        depth: 2,
        firstStep: 1,
        lastStep: 2,
        firstPc: 0,
        lastPc: 1,
        stepCount: 2,
        gas: 3,
        failed: false,
      },
      {
        index: 3,
        callType: null,
        label: '#3 depth 2 frame',
        depth: 2,
        firstStep: 4,
        lastStep: 5,
        firstPc: 0,
        lastPc: 1,
        stepCount: 2,
        gas: 3,
        failed: false,
      },
    ]);
    expect(analysis.frames[3]).toMatchObject({
      from: null,
      to: null,
      selector: null,
      error: null,
    });
    expect(analysis.totalGas).toBe(106);
  });

  it('handles an empty trace with and without a call tracer', () => {
    const withTree = mustAnalyze(rawTrace([]), probeTree());
    expect(withTree.totalSteps).toBe(0);
    expect(withTree.analyzedSteps).toBe(0);
    expect(withTree.partial).toBe(false);
    expect(withTree.steps).toEqual([]);
    expect(withTree.totalGas).toBe(0);
    expect(withTree.opcodeGas).toEqual([]);
    expect(withTree.hotPcs).toEqual([]);
    expect(withTree.frames).toHaveLength(5);
    expect(withTree.frames.every(frame => frame.stepCount === 0 && frame.depth === null)).toBe(
      true,
    );
    expect(withTree.failedFrames).toEqual([
      {
        frameIndex: 3,
        frameLabel: '#3 STATICCALL 0xa16e…c0de 0xdeadbeef',
        error: 'execution reverted',
        revertReason: null,
        pc: null,
        op: null,
        stepIndex: null,
        fromLastStep: false,
      },
    ]);

    const withoutTree = mustAnalyze(rawTrace([]), null);
    expect(withoutTree.callTracerAvailable).toBe(false);
    expect(withoutTree.frames).toEqual([]);
    expect(withoutTree.failedFrames).toEqual([]);
  });

  it('reports a zero share when no gas was spent', () => {
    const analysis = mustAnalyze(rawTrace([step(0, 'STOP', 100, 0)]), null);
    expect(analysis.totalGas).toBe(0);
    expect(analysis.opcodeGas).toEqual([
      { op: 'STOP', category: 'control', count: 1, gas: 0, share: 0 },
    ]);
    expect(analysis.hotPcs).toEqual([
      {
        frameIndex: 0,
        frameLabel: '#0 depth 1 frame',
        pc: 0,
        op: 'STOP',
        count: 1,
        gas: 0,
        share: 0,
      },
    ]);
  });

  it('treats exactly the step cap as a complete trace', () => {
    const steps = Array.from({ length: OPCODE_TRACE_MAX_STEPS }, () => step(7, 'ADD', 1_000, 3));
    const analysis = mustAnalyze(rawTrace(steps), null);
    expect(analysis.partial).toBe(false);
    expect(analysis.totalSteps).toBe(OPCODE_TRACE_MAX_STEPS);
    expect(analysis.analyzedSteps).toBe(OPCODE_TRACE_MAX_STEPS);
    expect(analysis.steps).toHaveLength(OPCODE_TRACE_MAX_STEPS);
  });

  it('analyzes only the first OPCODE_TRACE_MAX_STEPS steps and marks the result partial', () => {
    const steps = Array.from({ length: OPCODE_TRACE_MAX_STEPS + 1 }, () =>
      step(7, 'ADD', 1_000, 3),
    );
    const analysis = mustAnalyze(rawTrace(steps), null);
    expect(OPCODE_TRACE_MAX_STEPS).toBe(200_000);
    expect(analysis.partial).toBe(true);
    expect(analysis.totalSteps).toBe(200_001);
    expect(analysis.analyzedSteps).toBe(200_000);
    expect(analysis.steps).toEqual([]);
    expect(analysis.totalGas).toBe(600_000);
    expect(analysis.opcodeGas).toEqual([
      { op: 'ADD', category: 'arithmetic', count: 200_000, gas: 600_000, share: 1 },
    ]);
    expect(analysis.hotPcs).toEqual([
      {
        frameIndex: 0,
        frameLabel: '#0 depth 1 frame',
        pc: 7,
        op: 'ADD',
        count: 200_000,
        gas: 600_000,
        share: 1,
      },
    ]);
    expect(analysis.frames).toHaveLength(1);
    expect(analysis.frames[0]).toMatchObject({
      index: 0,
      stepCount: 200_000,
      firstStep: 0,
      lastStep: 199_999,
      firstPc: 7,
      lastPc: 7,
      gas: 600_000,
      depth: 1,
    });
    expect(analysis.failedFrames).toEqual([]);
  });

  it('keeps failed-frame step indexes inside the analyzed prefix when partial', () => {
    const steps = Array.from({ length: OPCODE_TRACE_MAX_STEPS - 1 }, () =>
      step(7, 'ADD', 1_000, 3),
    );
    steps.push(step(8, 'REVERT', 1_000, 0), step(7, 'ADD', 1_000, 3));
    const analysis = mustAnalyze(rawTrace(steps, { failed: true }), null);
    expect(analysis.partial).toBe(true);
    expect(analysis.totalSteps).toBe(200_001);
    expect(analysis.analyzedSteps).toBe(200_000);
    expect(analysis.steps).toEqual([]);
    expect(analysis.failedFrames).toEqual([
      {
        frameIndex: 0,
        frameLabel: '#0 depth 1 frame',
        error: null,
        revertReason: null,
        pc: 8,
        op: 'REVERT',
        stepIndex: 199_999,
        fromLastStep: false,
      },
    ]);
    expect(analysis.frames[0]).toMatchObject({
      lastStep: 199_999,
      lastPc: 8,
      stepCount: 200_000,
    });
    expect(opcodeRows(analysis)).toEqual([
      ['ADD', 'arithmetic', 199_999, 599_997],
      ['REVERT', 'control', 1, 0],
    ]);
    expect(hotRows(analysis)).toEqual([
      [0, 7, 'ADD', 599_997, 199_999],
      [0, 8, 'REVERT', 0, 1],
    ]);
  });
});

describe('extractFrameStackTrace', () => {
  const stackStep = (
    pc: number,
    op: string,
    gas: number,
    gasCost: number,
    depth = 1,
    stack: unknown = [],
  ) => ({ pc, op, gas, gasCost, depth, stack });

  const probeRawWithStacks = () => ({
    ...probeRaw(),
    structLogs: probeRaw().structLogs.map((entry, index) => ({
      ...entry,
      stack: [`0x${index}`],
    })),
  });

  const mustExtract = (raw: unknown, callTrace: CallTraceNode | null, frameIndex: number) => {
    const result = extractFrameStackTrace(raw, callTrace, frameIndex);
    if (result === null) throw new Error(`expected a frame stack trace for frame #${frameIndex}`);
    return result;
  };

  it('returns the root frame steps with their stack snapshots bottom → top', () => {
    const raw = rawTrace([
      stackStep(0, 'PUSH1', 100, 3, 1, []),
      stackStep(2, 'PUSH1', 97, 3, 1, ['0x80']),
      stackStep(4, 'MSTORE', 94, 3, 1, ['0x80', '0x40']),
      stackStep(5, 'STOP', 91, 0, 1, [`0x${'00'.repeat(31)}80`]),
    ]);
    expect(extractFrameStackTrace(raw, null, 0)).toEqual({
      frameIndex: 0,
      frameLabel: '#0 depth 1 frame',
      steps: [
        { pc: 0, op: 'PUSH1', gas: 100, gasCost: 3, depth: 1, stack: [] },
        { pc: 2, op: 'PUSH1', gas: 97, gasCost: 3, depth: 1, stack: ['0x80'] },
        { pc: 4, op: 'MSTORE', gas: 94, gasCost: 3, depth: 1, stack: ['0x80', '0x40'] },
        { pc: 5, op: 'STOP', gas: 91, gasCost: 0, depth: 1, stack: [`0x${'00'.repeat(31)}80`] },
      ],
      totalSteps: 4,
      truncated: false,
    });
  });

  it('keeps nested frames out of a parent frame and labels it from the call tracer', () => {
    const raw = probeRawWithStacks();
    const root = mustExtract(raw, probeTree(), 0);
    expect(root.frameLabel).toBe('#0 CALL 0x5fbd…0aa3 0x12345678');
    expect(root.steps.map(step => step.pc)).toEqual([0, 2, 4, 5, 6, 7, 40, 41, 43, 44, 45]);
    expect(root.steps.every(step => step.depth === 1)).toBe(true);
    expect(root.steps.map(step => step.stack)).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 11, 12, 16, 19].map(index => [`0x${index}`]),
    );
    expect([root.steps.length, root.totalSteps, root.truncated]).toEqual([11, 11, false]);

    const child = mustExtract(raw, probeTree(), 2);
    expect(child.frameLabel).toBe('#2 CALL 0xa16e…c0de 0xabcdef01');
    expect(child.steps.map(step => step.op)).toEqual(['PUSH1', 'PUSH1', 'SSTORE', 'STOP']);
    expect(child.steps.map(step => step.stack)).toEqual([7, 8, 9, 10].map(index => [`0x${index}`]));
    expect([child.steps.length, child.totalSteps]).toEqual([4, 4]);

    const analysis = mustAnalyze(raw, probeTree());
    for (const frame of analysis.frames) {
      if (frame.stepCount === 0) continue;
      const extracted = mustExtract(raw, probeTree(), frame.index);
      expect(extracted.frameLabel, String(frame.index)).toBe(frame.label);
      expect(extracted.totalSteps, String(frame.index)).toBe(frame.stepCount);
      expect(extracted.steps, String(frame.index)).toHaveLength(frame.stepCount);
    }
  });

  it('returns null for a code-less child that consumed its call-tracer child', () => {
    const raw = probeRawWithStacks();
    expect(extractFrameStackTrace(raw, probeTree(), 1)).toBeNull();
    expect(mustExtract(raw, probeTree(), 2).frameLabel).toBe('#2 CALL 0xa16e…c0de 0xabcdef01');
    expect(mustExtract(raw, probeTree(), 3).steps.map(step => step.op)).toEqual([
      'PUSH1',
      'PUSH1',
      'REVERT',
    ]);
    expect(mustExtract(raw, probeTree(), 4).steps.map(step => step.op)).toEqual([
      'JUMPDEST',
      'STOP',
    ]);
  });

  it('extracts depth-inferred frames when the call tracer is missing', () => {
    const raw = probeRawWithStacks();
    const child = mustExtract(raw, null, 1);
    expect(child.frameLabel).toBe('#1 depth 2 frame');
    expect(child.steps.map(step => step.pc)).toEqual([0, 2, 4, 5]);
    expect(child.steps.map(step => step.stack)).toEqual([7, 8, 9, 10].map(index => [`0x${index}`]));
    const reverted = mustExtract(raw, null, 2);
    expect(reverted.frameLabel).toBe('#2 depth 2 frame');
    expect(reverted.steps.map(step => step.op)).toEqual(['PUSH1', 'PUSH1', 'REVERT']);
  });

  it('filters non-string stack entries and defaults a missing stack to empty', () => {
    const structLogs: unknown[] = [
      { pc: 0, op: 'PUSH1', gas: 100, gasCost: 3, depth: 1 },
      { pc: 1, op: 'PUSH1', gas: 97, gasCost: 3, depth: 1, stack: '0x1' },
      { pc: 2, op: 'PUSH1', gas: 94, gasCost: 3, depth: 1, stack: null },
      {
        pc: 3,
        op: 'PUSH1',
        gas: 91,
        gasCost: 3,
        depth: 1,
        stack: ['0x1', 7, null, { a: 1 }, '0x2'],
      },
      { pc: 4, op: 'STOP', gas: 88, gasCost: 0, depth: 1, stack: [] },
    ];
    const result = mustExtract({ structLogs }, null, 0);
    expect(result.steps.map(step => step.stack)).toEqual([[], [], [], ['0x1', '0x2'], []]);
    expect(result.totalSteps).toBe(5);
  });

  it('returns null for non-integer and out-of-range frame indexes', () => {
    const raw = probeRawWithStacks();
    for (const index of [-1, 5, 99, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(extractFrameStackTrace(raw, probeTree(), index), String(index)).toBeNull();
    }
  });

  it('returns null when raw is not a struct-logger result', () => {
    const malformed: unknown[] = [null, undefined, 42, 'trace', [], {}, { structLogs: 'nope' }];
    for (const raw of malformed) {
      expect(extractFrameStackTrace(raw, null, 0)).toBeNull();
      expect(extractFrameStackTrace(raw, probeTree(), 0)).toBeNull();
    }
  });

  it('returns null for a frame that ran no steps', () => {
    expect(extractFrameStackTrace(rawTrace([]), probeTree(), 0)).toBeNull();
    expect(extractFrameStackTrace(rawTrace([]), null, 0)).toBeNull();
  });

  it('aligns nested CALL children like analyzeOpcodeTrace', () => {
    const raw = rawTrace([
      stackStep(0, 'PUSH1', 10_000, 3),
      stackStep(2, 'CALL', 9_997, 900, 1, ['0x1']),
      stackStep(3, 'DELEGATECALL', 9_000, 800, 1, ['0x2']),
      stackStep(0, 'PUSH1', 8_000, 3, 2),
      stackStep(2, 'STATICCALL', 7_997, 700, 2, ['0x3']),
      stackStep(0, 'JUMPDEST', 7_000, 1, 3, []),
      stackStep(1, 'STOP', 6_999, 0, 3, []),
      stackStep(3, 'STOP', 6_000, 0, 2, ['0x4']),
      stackStep(4, 'STOP', 5_000, 0, 1, ['0x5']),
    ]);
    const callTrace = tree({
      type: 'CALL',
      calls: [
        { type: 'CALL', to: EOA_TO, gas: 100, gasUsed: 0 },
        {
          type: 'DELEGATECALL',
          to: CHILD_TO,
          gas: 800,
          gasUsed: 500,
          calls: [{ type: 'STATICCALL', to: GRAND_TO, gas: 700, gasUsed: 2 }],
        },
      ],
    });
    const analysis = mustAnalyze(raw, callTrace);
    expect(analysis.frames.map(frame => frame.label)).toEqual([
      '#0 CALL 0x5fbd…0aa3',
      '#1 CALL 0xbeef…1234',
      '#2 DELEGATECALL 0xa16e…c0de',
      '#3 STATICCALL 0x7777…7777',
    ]);
    expect(analysis.frames.map(frame => frame.stepCount)).toEqual([4, 0, 3, 2]);
    expect(extractFrameStackTrace(raw, callTrace, 1)).toBeNull();
    const delegated = mustExtract(raw, callTrace, 2);
    expect(delegated).toMatchObject({
      frameIndex: 2,
      frameLabel: '#2 DELEGATECALL 0xa16e…c0de',
      totalSteps: 3,
      truncated: false,
    });
    expect(delegated.steps.map(step => [step.pc, step.op, step.stack])).toEqual([
      [0, 'PUSH1', []],
      [2, 'STATICCALL', ['0x3']],
      [3, 'STOP', ['0x4']],
    ]);
    const grandchild = mustExtract(raw, callTrace, 3);
    expect(grandchild).toMatchObject({
      frameIndex: 3,
      frameLabel: '#3 STATICCALL 0x7777…7777',
      totalSteps: 2,
    });
    expect(grandchild.steps.map(step => step.op)).toEqual(['JUMPDEST', 'STOP']);
  });

  it('caps a frame at FRAME_STACK_MAX_STEPS and reports truncation', () => {
    expect(FRAME_STACK_MAX_STEPS).toBe(20_000);
    const capped = rawTrace(
      Array.from({ length: FRAME_STACK_MAX_STEPS + 1 }, (_, i) => ({
        pc: i % 256,
        op: 'ADD',
        gas: 1_000,
        gasCost: 3,
        depth: 1,
        stack: ['0x1', '0x2'],
      })),
    );
    const result = mustExtract(capped, null, 0);
    expect(result.steps).toHaveLength(FRAME_STACK_MAX_STEPS);
    expect(result.totalSteps).toBe(FRAME_STACK_MAX_STEPS + 1);
    expect(result.truncated).toBe(true);
    expect(result.steps[0]).toEqual({
      pc: 0,
      op: 'ADD',
      gas: 1_000,
      gasCost: 3,
      depth: 1,
      stack: ['0x1', '0x2'],
    });
    expect(result.steps[FRAME_STACK_MAX_STEPS - 1].pc).toBe((FRAME_STACK_MAX_STEPS - 1) % 256);

    const exact = rawTrace(
      Array.from({ length: FRAME_STACK_MAX_STEPS }, (_, i) => ({
        pc: i % 256,
        op: 'ADD',
        gas: 1_000,
        gasCost: 3,
        depth: 1,
        stack: [],
      })),
    );
    const complete = mustExtract(exact, null, 0);
    expect(complete.steps).toHaveLength(FRAME_STACK_MAX_STEPS);
    expect(complete.totalSteps).toBe(FRAME_STACK_MAX_STEPS);
    expect(complete.truncated).toBe(false);
  });

  it('counts only the frame own steps toward the cap', () => {
    const root = Array.from({ length: FRAME_STACK_MAX_STEPS - 1 }, (_, i) =>
      stackStep(i, 'ADD', 1_000, 3),
    );
    const nested = Array.from({ length: 5 }, () => stackStep(0, 'SSTORE', 500, 100, 2, ['0x1']));
    const raw = rawTrace([
      ...root,
      stackStep(1, 'CALL', 900, 500),
      ...nested,
      stackStep(2, 'STOP', 400, 0),
    ]);
    const result = mustExtract(raw, null, 0);
    expect(result.steps).toHaveLength(FRAME_STACK_MAX_STEPS);
    expect(result.totalSteps).toBe(FRAME_STACK_MAX_STEPS + 1);
    expect(result.truncated).toBe(true);
    expect(result.steps[FRAME_STACK_MAX_STEPS - 1].op).toBe('CALL');
    expect(result.steps.some(step => step.depth === 2)).toBe(false);
    const child = mustExtract(raw, null, 1);
    expect(child.steps).toHaveLength(5);
    expect(child.steps.every(step => step.op === 'SSTORE')).toBe(true);
  });

  it('extracts frames inside the analyzed prefix and returns null beyond it', () => {
    const structLogs: Record<string, unknown>[] = [
      { pc: 0, op: 'PUSH1', gas: 10_000, gasCost: 3, depth: 1, stack: [] },
      { pc: 2, op: 'CALL', gas: 9_997, gasCost: 900, depth: 1, stack: ['0x1'] },
    ];
    for (let i = 0; i < OPCODE_TRACE_MAX_STEPS; i += 1) {
      structLogs.push({ pc: 0, op: 'ADD', gas: 1_000, gasCost: 3, depth: 2, stack: [`0x${i}`] });
    }
    structLogs.push({ pc: 0, op: 'JUMPDEST', gas: 100, gasCost: 1, depth: 3, stack: ['0x9'] });
    const raw = { ...rawTrace([]), structLogs };
    const callTrace = tree({
      type: 'CALL',
      calls: [
        { type: 'CALL', to: CHILD_TO, gas: 800, gasUsed: 600 },
        { type: 'STATICCALL', to: GRAND_TO, gas: 50, gasUsed: 1 },
      ],
    });

    const analysis = mustAnalyze(raw, callTrace);
    expect(analysis.partial).toBe(true);
    expect(analysis.totalSteps).toBe(OPCODE_TRACE_MAX_STEPS + 3);
    expect(analysis.steps).toEqual([]);
    expect(analysis.frames.map(frame => frame.stepCount)).toEqual([2, 199_998, 0]);

    const root = mustExtract(raw, callTrace, 0);
    expect(root.steps.map(step => step.op)).toEqual(['PUSH1', 'CALL']);
    expect([root.steps.length, root.totalSteps, root.truncated]).toEqual([2, 2, false]);

    const child = mustExtract(raw, callTrace, 1);
    expect(child.steps).toHaveLength(FRAME_STACK_MAX_STEPS);
    expect(child.totalSteps).toBe(199_998);
    expect(child.truncated).toBe(true);
    expect(child.steps[0].stack).toEqual(['0x0']);
    expect(child.steps[FRAME_STACK_MAX_STEPS - 1].stack).toEqual([
      `0x${FRAME_STACK_MAX_STEPS - 1}`,
    ]);

    expect(extractFrameStackTrace(raw, callTrace, 2)).toBeNull();
  });

  it('never attaches stack snapshots in analyzeOpcodeTrace or normalizeStructLogTrace', () => {
    const raw = probeRawWithStacks();
    const analysis = mustAnalyze(raw, probeTree());
    expect(analysis.steps).toHaveLength(20);
    expect(analysis.steps.every(step => !('stack' in step))).toBe(true);
    expect(Object.keys(analysis.steps[0])).toEqual(['pc', 'op', 'gas', 'gasCost', 'depth']);
    const normalized = normalizeStructLogTrace(raw);
    expect(normalized?.steps.every(step => !('stack' in step))).toBe(true);
    expect(normalized?.steps[0]).toEqual({
      pc: 0,
      op: 'PUSH1',
      gas: 100_000,
      gasCost: 3,
      depth: 1,
    });
  });
});
