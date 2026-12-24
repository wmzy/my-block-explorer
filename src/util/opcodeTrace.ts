import {
  isCallFamilyOpcode,
  isRevertOpcode,
  opcodeCategory,
  type OpcodeCategory,
} from './evmOpcodes';
import type { CallTraceNode } from './traceFormat';

/**
 * Opcode-level tracing (struct logger) analysis.
 *
 * Pure module: normalization, per-opcode gas aggregation, hot-PC aggregation,
 * frame alignment against the call tracer tree, failed-frame revert PCs, and
 * per-frame stack extraction from stack-enabled traces. Consumed by the
 * transaction detail card and (later) MCP; no browser imports.
 */

export type { OpcodeCategory };

/** Nodes that return more steps than this are analyzed up to the cap and marked partial. */
export const OPCODE_TRACE_MAX_STEPS = 200_000;

/** Hot PCs kept per transaction (sorted by own gas, descending). */
export const HOT_PC_LIMIT = 10;

/** One executed step from the node's struct logger (stack/memory/storage stripped). */
export type StructLogStep = {
  pc: number;
  op: string;
  /** Gas remaining before the opcode ran (node value). */
  gas: number;
  /** Node-reported step cost; for CALL-family opcodes this includes forwarded gas. */
  gasCost: number;
  /** Node depth: the transaction root frame is 1. */
  depth: number;
};

export type OpcodeGasRow = {
  op: string;
  category: OpcodeCategory;
  count: number;
  /** Own gas (forwarded call gas excluded where known). */
  gas: number;
  /** Fraction of `totalGas` (0..1). */
  share: number;
};

export type HotPcRow = {
  frameIndex: number;
  frameLabel: string;
  pc: number;
  op: string;
  count: number;
  /** Own gas summed at this (frame, pc). */
  gas: number;
  /** Fraction of `totalGas` (0..1). */
  share: number;
};

export type OpcodeFrame = {
  /** Depth-first preorder index; 0 is the transaction root frame. */
  index: number;
  /** Call type from the call tracer (CALL, STATICCALL, ...); null when inferred from depth. */
  callType: string | null;
  from: string | null;
  to: string | null;
  /** Call-tracer input: calldata for calls, init code for CREATE / CREATE2 frames. */
  input: string | null;
  selector: string | null;
  error: string | null;
  revertReason: string | null;
  failed: boolean;
  /** Short display label, e.g. `#2 STATICCALL 0xa16E02E8…F5B5d2be 0x12345678`. */
  label: string;
  /** Node depth of the frame's steps (root = 1); null when the frame ran no steps. */
  depth: number | null;
  firstPc: number | null;
  lastPc: number | null;
  /** Index into `OpcodeTraceAnalysis.steps`; null when the frame ran no steps. */
  firstStep: number | null;
  lastStep: number | null;
  stepCount: number;
  /** Own gas of this frame's steps. */
  gas: number;
};

export type FailedFramePc = {
  frameIndex: number;
  frameLabel: string;
  error: string | null;
  revertReason: string | null;
  /** Last REVERT / INVALID step of the frame; null when it recorded none. */
  pc: number | null;
  op: string | null;
  /** Index into `OpcodeTraceAnalysis.steps`; null when the frame ran no steps. */
  stepIndex: number | null;
  /** True when `pc` is the frame's last executed step rather than a REVERT/INVALID (e.g. out of gas). */
  fromLastStep: boolean;
};

export type OpcodeTraceAnalysis = {
  /** Raw structLogs length as reported by the node (before the step cap). */
  totalSteps: number;
  /** Steps actually normalized and aggregated. */
  analyzedSteps: number;
  /** True when raw steps exceeded `OPCODE_TRACE_MAX_STEPS`; `steps` is then empty. */
  partial: boolean;
  /** Node's top-level failed flag. */
  failed: boolean;
  /** Node's top-level returnValue (hex), or null. */
  returnValue: string | null;
  /** Node's top-level gas figure (gas used by the trace), or null. */
  gasUsed: number | null;
  /** Normalized steps; empty when `partial` (aggregates only). */
  steps: StructLogStep[];
  frames: OpcodeFrame[];
  failedFrames: FailedFramePc[];
  /** Sorted by gas descending, then count descending, then opcode ascending. */
  opcodeGas: OpcodeGasRow[];
  /** Top `HOT_PC_LIMIT` by gas descending. */
  hotPcs: HotPcRow[];
  /** Sum of own gas over analyzed steps. */
  totalGas: number;
  /** False when the call tracer was absent: frames are depth-inferred and call gas includes forwarded amounts. */
  callTracerAvailable: boolean;
};

export type NormalizedStructLogTrace = {
  steps: StructLogStep[];
  failed: boolean;
  returnValue: string | null;
  gasUsed: number | null;
};

const finiteNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const normalizeStep = (raw: unknown): StructLogStep | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const { pc, op, gas, gasCost, depth } = raw as Record<string, unknown>;
  if (!finiteNonNegative(pc) || !finiteNonNegative(gas) || !finiteNonNegative(gasCost)) {
    return null;
  }
  if (!finiteNonNegative(depth) || depth < 1) return null;
  if (typeof op !== 'string' || op === '') return null;
  return { pc, op, gas, gasCost, depth };
};

/** The node's stack (bottom → top) minus non-string entries; empty when absent or malformed. */
const readStack = (raw: unknown): string[] => {
  const stack = (raw as { stack?: unknown }).stack;
  return Array.isArray(stack)
    ? stack.filter((item): item is string => typeof item === 'string')
    : [];
};

/** A step that also keeps its stack snapshot; a bad stack never invalidates the step. */
const normalizeStackStep = (raw: unknown): FrameStackStep | null => {
  const step = normalizeStep(raw);
  return step === null ? null : { ...step, stack: readStack(raw) };
};

type NormalizedTrace<Step extends StructLogStep> = Omit<NormalizedStructLogTrace, 'steps'> & {
  steps: Step[];
};

const normalizeTrace = <Step extends StructLogStep>(
  raw: unknown,
  normalizeEntry: (entry: unknown) => Step | null,
): NormalizedTrace<Step> | null => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.structLogs)) return null;
  const steps: Step[] = [];
  for (const entry of record.structLogs) {
    const step = normalizeEntry(entry);
    if (step !== null) steps.push(step);
  }
  return {
    steps,
    failed: record.failed === true,
    returnValue: typeof record.returnValue === 'string' ? record.returnValue : null,
    gasUsed: finiteNonNegative(record.gas) ? record.gas : null,
  };
};

/**
 * Normalize a node's default-tracer result. Returns null when `raw` is not a
 * struct-logger result (`structLogs` array missing); invalid step entries are
 * skipped. Truncation to `OPCODE_TRACE_MAX_STEPS` is the analyzer's job.
 */
export function normalizeStructLogTrace(raw: unknown): NormalizedStructLogTrace | null {
  return normalizeTrace(raw, normalizeStep);
}

/** Raw `structLogs` length; only called once normalization succeeded. */
const rawStepCount = (raw: unknown): number => {
  const structLogs = (raw as { structLogs?: unknown }).structLogs;
  return Array.isArray(structLogs) ? structLogs.length : 0;
};

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const shortAddress = (address: string): string =>
  address.length > 10 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;

type HotEntry = { pc: number; op: string; count: number; gas: number };

type FrameState = {
  frame: OpcodeFrame;
  /** Call-tracer node backing the frame; null for depth-inferred frames. */
  node: CallTraceNode | null;
  /** Call-tracer children of the node, in execution order. */
  children: FrameState[];
  /** Next child index considered by a CALL-family step of this frame. */
  cursor: number;
  /** Child consumed by the last CALL-family step; pushed only when the next step descends. */
  pending: FrameState | null;
  /** Depth of the steps assigned to the frame (negative before the first one). */
  depth: number;
  lastOp: string | null;
  /** Last REVERT / INVALID step; `revertIndex` is -1 when the frame recorded none. */
  revertPc: number;
  revertOp: string | null;
  revertIndex: number;
};

/** Analyzer result before the public `steps` rule: always carries the analyzed prefix. */
type AnalyzedTrace<Step extends StructLogStep> = Omit<OpcodeTraceAnalysis, 'steps'> & {
  steps: Step[];
};

/**
 * Analyze a default-tracer result, aligning frames with `callTrace` when
 * present (depth + call-family opcode order; EOA/precompile calls consume
 * their call-tracer child without producing steps). `normalizeEntry` decides
 * which fields each step keeps.
 */
const analyzeTrace = <Step extends StructLogStep>(
  raw: unknown,
  callTrace: CallTraceNode | null,
  normalizeEntry: (entry: unknown) => Step | null,
): AnalyzedTrace<Step> | null => {
  const trace = normalizeTrace(raw, normalizeEntry);
  if (trace === null) return null;

  const partial = trace.steps.length > OPCODE_TRACE_MAX_STEPS;
  const analyzed = partial ? trace.steps.slice(0, OPCODE_TRACE_MAX_STEPS) : trace.steps;

  const states: FrameState[] = [];

  const createState = (node: CallTraceNode | null, depth: number | null): FrameState => {
    const index = states.length;
    const label =
      node === null
        ? `#${index} depth ${depth ?? '?'} frame`
        : [`#${index}`, node.type, node.to === null ? null : shortAddress(node.to), node.selector]
            .filter((part): part is string => part !== null)
            .join(' ');
    const state: FrameState = {
      frame: {
        index,
        callType: node?.type ?? null,
        from: node?.from ?? null,
        to: node?.to ?? null,
        input: node?.input ?? null,
        selector: node?.selector ?? null,
        error: node?.error ?? null,
        revertReason: node?.revertReason ?? null,
        failed: false,
        label,
        depth,
        firstPc: null,
        lastPc: null,
        firstStep: null,
        lastStep: null,
        stepCount: 0,
        gas: 0,
      },
      node,
      children: [],
      cursor: 0,
      pending: null,
      depth: depth ?? -1,
      lastOp: null,
      revertPc: -1,
      revertOp: null,
      revertIndex: -1,
    };
    states.push(state);
    return state;
  };

  // DFS preorder: every call-tracer node becomes a frame, indexed in preorder.
  const flatten = (node: CallTraceNode): FrameState => {
    const state = createState(node, null);
    for (const child of node.calls) state.children.push(flatten(child));
    return state;
  };

  const consumeChild = (state: FrameState, op: string): FrameState | null => {
    for (let c = state.cursor; c < state.children.length; c += 1) {
      const child = state.children[c];
      if (child.frame.callType?.toUpperCase() === op) {
        state.cursor = c + 1;
        state.pending = child;
        return child;
      }
    }
    return null;
  };

  const forwardedGasOf = (child: FrameState | null): number | null => {
    const gas = child?.node?.gas;
    if (gas === null || gas === undefined) return null;
    const value = Number(gas);
    return Number.isSafeInteger(value) ? value : null;
  };

  let totalGas = 0;
  const opTotals = new Map<string, { count: number; gas: number }>();
  const hotByFrame = new Map<number, Map<number, HotEntry>>();
  const stack: FrameState[] = [];
  if (callTrace !== null) stack.push(flatten(callTrace));

  for (let i = 0; i < analyzed.length; i += 1) {
    const step = analyzed[i];
    let top = stack[stack.length - 1];
    if (top !== undefined && top.depth < 0) top.depth = step.depth;
    while (top !== undefined && step.depth < top.depth) {
      stack.pop();
      top = stack[stack.length - 1];
    }
    if (top === undefined) {
      // First step without a call tracer (or a trace that undercuts the root).
      top = createState(null, step.depth);
      stack.push(top);
    } else if (step.depth > top.depth) {
      // Descend into the child consumed by the previous CALL-family step, if any.
      const pending = top.pending;
      top.pending = null;
      if (pending !== null) {
        pending.depth = step.depth;
        stack.push(pending);
        top = pending;
      } else {
        const synthetic = createState(null, step.depth);
        stack.push(synthetic);
        top = synthetic;
      }
    } else {
      // Same frame continues: a consumed code-less call produced no steps.
      top.pending = null;
    }

    const frame = top.frame;
    if (frame.firstStep === null) {
      frame.firstStep = i;
      frame.firstPc = step.pc;
      frame.depth = step.depth;
    }
    frame.lastStep = i;
    frame.lastPc = step.pc;
    frame.stepCount += 1;
    top.lastOp = step.op;
    if (isRevertOpcode(step.op)) {
      top.revertPc = step.pc;
      top.revertOp = step.op;
      top.revertIndex = i;
    }

    let ownGas = step.gasCost;
    if (isCallFamilyOpcode(step.op)) {
      const childState = consumeChild(top, step.op);
      const next = i + 1 < analyzed.length ? analyzed[i + 1] : null;
      if (next !== null && next.depth > step.depth) {
        // The callee started executing: its first step holds the forwarded gas.
        ownGas = Math.max(0, step.gasCost - next.gas);
      } else {
        // Code-less call (EOA transfer, precompile, failing value check): the
        // call-tracer child carries the gas that was forwarded.
        const forwarded = forwardedGasOf(childState);
        if (forwarded !== null) ownGas = Math.max(0, step.gasCost - forwarded);
      }
    }

    frame.gas += ownGas;
    totalGas += ownGas;

    const opTotal = opTotals.get(step.op);
    if (opTotal === undefined) opTotals.set(step.op, { count: 1, gas: ownGas });
    else {
      opTotal.count += 1;
      opTotal.gas += ownGas;
    }

    let byPc = hotByFrame.get(frame.index);
    if (byPc === undefined) {
      byPc = new Map();
      hotByFrame.set(frame.index, byPc);
    }
    const hot = byPc.get(step.pc);
    if (hot === undefined) byPc.set(step.pc, { pc: step.pc, op: step.op, count: 1, gas: ownGas });
    else {
      hot.count += 1;
      hot.gas += ownGas;
    }
  }

  for (const state of states) {
    const reverted = state.revertIndex >= 0;
    state.frame.failed =
      state.frame.error !== null || state.frame.revertReason !== null || reverted;
  }
  const root = states[0];
  // The top-level flag means the transaction itself reverted — even when the
  // only REVERT/INVALID steps sit in a child frame whose failure was caught.
  if (trace.failed && root !== undefined) root.frame.failed = true;

  const failedFrames: FailedFramePc[] = [];
  for (const state of states) {
    const { frame } = state;
    if (!frame.failed) continue;
    const hasRevert = state.revertIndex >= 0;
    const hasSteps = frame.firstStep !== null;
    failedFrames.push({
      frameIndex: frame.index,
      frameLabel: frame.label,
      error: frame.error,
      revertReason: frame.revertReason,
      pc: hasRevert ? state.revertPc : hasSteps ? frame.lastPc : null,
      op: hasRevert ? state.revertOp : hasSteps ? state.lastOp : null,
      stepIndex: hasRevert ? state.revertIndex : hasSteps ? frame.lastStep : null,
      fromLastStep: !hasRevert && hasSteps,
    });
  }

  const opcodeGas: OpcodeGasRow[] = [];
  for (const [op, total] of opTotals) {
    opcodeGas.push({
      op,
      category: opcodeCategory(op),
      count: total.count,
      gas: total.gas,
      share: totalGas > 0 ? total.gas / totalGas : 0,
    });
  }
  opcodeGas.sort((a, b) => b.gas - a.gas || b.count - a.count || compareText(a.op, b.op));

  const allHot: { frameIndex: number; entry: HotEntry }[] = [];
  for (const [frameIndex, byPc] of hotByFrame) {
    for (const entry of byPc.values()) allHot.push({ frameIndex, entry });
  }
  allHot.sort(
    (a, b) =>
      b.entry.gas - a.entry.gas ||
      b.entry.count - a.entry.count ||
      a.entry.pc - b.entry.pc ||
      a.frameIndex - b.frameIndex,
  );
  const hotPcs: HotPcRow[] = allHot.slice(0, HOT_PC_LIMIT).map(({ frameIndex, entry }) => ({
    frameIndex,
    frameLabel: states[frameIndex].frame.label,
    pc: entry.pc,
    op: entry.op,
    count: entry.count,
    gas: entry.gas,
    share: totalGas > 0 ? entry.gas / totalGas : 0,
  }));

  return {
    totalSteps: rawStepCount(raw),
    analyzedSteps: analyzed.length,
    partial,
    failed: trace.failed,
    returnValue: trace.returnValue,
    gasUsed: trace.gasUsed,
    steps: analyzed,
    frames: states.map(state => state.frame),
    failedFrames,
    opcodeGas,
    hotPcs,
    totalGas,
    callTracerAvailable: callTrace !== null,
  };
};

/**
 * Analyze a default-tracer result, aligning frames with `callTrace` when
 * present (depth + call-family opcode order; EOA/precompile calls consume
 * their call-tracer child without producing steps).
 */
export function analyzeOpcodeTrace(
  raw: unknown,
  callTrace: CallTraceNode | null,
): OpcodeTraceAnalysis | null {
  const analysis = analyzeTrace(raw, callTrace, normalizeStep);
  if (analysis === null) return null;
  // Aggregates only: the steps of a partial trace would end mid-frame.
  return { ...analysis, steps: analysis.partial ? [] : analysis.steps };
}

/** Cap for steps returned in one frame's stack segment. */
export const FRAME_STACK_MAX_STEPS = 20_000;

export type FrameStackStep = StructLogStep & {
  /** Stack snapshot before the opcode ran, bottom → top (top is the last element). */
  stack: string[];
};

export type FrameStackTrace = {
  frameIndex: number;
  frameLabel: string;
  /** Frame steps in execution order, each with its stack snapshot. */
  steps: FrameStackStep[];
  /** Steps the frame ran in the analyzed trace; greater than steps.length when truncated. */
  totalSteps: number;
  /** True when the frame ran more than FRAME_STACK_MAX_STEPS steps. */
  truncated: boolean;
};

/**
 * Extract one frame's own steps with their stack snapshots from a stack-enabled
 * default-tracer result, aligned with `callTrace` exactly like
 * `analyzeOpcodeTrace`. Returns null when `raw` is not a struct-logger result,
 * the frame index is out of range, or the frame ran no analyzed step.
 */
export function extractFrameStackTrace(
  raw: unknown,
  callTrace: CallTraceNode | null,
  frameIndex: number,
): FrameStackTrace | null {
  if (!Number.isInteger(frameIndex)) return null;
  const analysis = analyzeTrace(raw, callTrace, normalizeStackStep);
  if (analysis === null) return null;
  const frame = analysis.frames[frameIndex];
  if (frame === undefined) return null;
  if (frame.firstStep === null || frame.lastStep === null) return null;
  // The [firstStep, lastStep] span also holds the steps of nested frames; keep
  // only the steps this frame ran.
  const steps: FrameStackStep[] = [];
  for (
    let i = frame.firstStep;
    i <= frame.lastStep && steps.length < FRAME_STACK_MAX_STEPS;
    i += 1
  ) {
    const step = analysis.steps[i];
    if (step.depth === frame.depth) steps.push(step);
  }
  return {
    frameIndex,
    frameLabel: frame.label,
    steps,
    totalSteps: frame.stepCount,
    truncated: frame.stepCount > steps.length,
  };
}
