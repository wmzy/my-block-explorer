import { useMemo, useState } from 'react';
import { cx } from '@linaria/core';

import { Button } from '@/components/ui/Button';
import { shortAddress } from '@/components/ui/EnsInline';
import { disassembleBytecode, type DisassemblyInstruction } from '@/util/evmDisassemble';
import { formatNumber } from '@/util/format';
import {
  FRAME_STACK_MAX_STEPS,
  OPCODE_TRACE_MAX_STEPS,
  type FrameStackTrace,
  type OpcodeFrame,
  type OpcodeTraceAnalysis,
  type StructLogStep,
} from '@/util/opcodeTrace';
import {
  fetchFrameCode,
  fetchOpcodeStackTrace,
  isOpcodeTraceUnsupportedError,
  OPCODE_STACK_BUDGET_MS,
  type FrameCodeSource,
} from '@/util/opcodeTraceRpc';
import { TimeoutError } from '@/util/withTimeout';

import {
  opcodeFrameActionRowStyle,
  opcodeFrameActionsStyle,
  opcodeFrameCountStyle,
  opcodeFrameExecutedLabelStyle,
  opcodeFrameExecutedStyle,
  opcodeFrameIndexStyle,
  opcodeFrameSelectStyle,
  opcodeFrameStackCellStyle,
  opcodeFrameTitleRowStyle,
  opcodeFrameViewButtonStyle,
  opcodeFrameViewGroupStyle,
  opcodeSectionStyle,
  opcodeSectionTitleStyle,
  opcodeStepRowStyle,
  opcodeStepWindowStyle,
  replayCaveatStyle,
  stateDiffMutedStyle,
} from './styles';

/** Rows rendered per chunk in the step and disassembly lists. */
const CHUNK_ROWS = 200;
/** Stack entries shown in a step row's stack cell, top first. */
const STACK_CELL_ENTRIES = 3;

const NO_TARGET_TEXT =
  'No target address: call frames could not be aligned with the call tracer, so bytecode cannot be located.';
const NO_INIT_CODE_TEXT =
  'No init code: the call tracer reported this creation frame without its input, so bytecode cannot be located.';
const STACK_UNSUPPORTED_TEXT =
  'Stack trace not supported by this RPC — debug_traceTransaction with stack snapshots is unavailable.';
const TRUNCATED_TITLE_TEXT = 'PUSH immediate cut off by the end of the code.';

/** Where the shown bytecode came from; creation frames carry theirs in the call trace. */
type CodeOrigin = FrameCodeSource | 'init-code';

type CodeState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'loaded'; instructions: DisassemblyInstruction[]; bytes: number; origin: CodeOrigin }
  | { phase: 'no-code' }
  | { phase: 'error' };

type StackState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'loaded'; trace: FrameStackTrace }
  | { phase: 'unsupported' }
  | { phase: 'error'; timedOut: boolean };

/** What a frame's bytecode is read from. */
type CodeTarget =
  | { kind: 'create'; code: string }
  | { kind: 'account'; address: string }
  | { kind: 'missing'; reason: string };

type FrameView = 'executed' | 'disassembly';

const codeTarget = (frame: OpcodeFrame): CodeTarget => {
  if (frame.callType === 'CREATE' || frame.callType === 'CREATE2') {
    return frame.input === null
      ? { kind: 'missing', reason: NO_INIT_CODE_TEXT }
      : { kind: 'create', code: frame.input };
  }
  return frame.to === null
    ? { kind: 'missing', reason: NO_TARGET_TEXT }
    : { kind: 'account', address: frame.to };
};

const codeOriginText = (origin: CodeOrigin, blockNumber: number | null): string => {
  switch (origin) {
    case 'init-code':
      return 'init code from the call trace';
    case 'prior-block':
      return blockNumber === null
        ? 'code read at the block before this transaction'
        : `code read at block ${blockNumber - 1} (the block before this transaction)`;
    case 'block':
      return `code read at the end of block ${blockNumber}`;
    case 'latest':
      return 'current code at the latest block';
  }
};

/** First failed frame that ran steps, else the first frame that ran steps. */
const defaultFrameIndex = (analysis: OpcodeTraceAnalysis): number | null => {
  const failed = analysis.failedFrames.find(
    failed => analysis.frames[failed.frameIndex].stepCount > 0,
  );
  if (failed !== undefined) return failed.frameIndex;
  return analysis.frames.find(frame => frame.stepCount > 0)?.index ?? null;
};

/** The frame's own steps from the shared analysis; null when the trace is too large to keep them. */
const analyzedFrameSteps = (
  analysis: OpcodeTraceAnalysis,
  frame: OpcodeFrame,
): StructLogStep[] | null => {
  const { firstStep, lastStep, depth } = frame;
  if (analysis.partial || firstStep === null || lastStep === null || depth === null) return null;
  // The [firstStep, lastStep] span also holds nested frames' steps; keep only this frame's own,
  // matching the stack segment returned by extractFrameStackTrace.
  return analysis.steps.slice(firstStep, lastStep + 1).filter(step => step.depth === depth);
};

const instructionTitle = (instruction: DisassemblyInstruction): string | undefined => {
  if (instruction.description === null) {
    return instruction.truncated ? TRUNCATED_TITLE_TEXT : undefined;
  }
  return instruction.truncated
    ? `${instruction.description} ${TRUNCATED_TITLE_TEXT}`
    : instruction.description;
};

/** Top-first stack preview: the top few entries, then how many more sit below them. */
const stackCellText = (stack: string[]): string => {
  if (stack.length === 0) return '—';
  const top = stack.slice(-STACK_CELL_ENTRIES).reverse().join(' · ');
  const hidden = stack.length - STACK_CELL_ENTRIES;
  return hidden > 0 ? `${top} +${hidden}` : top;
};

/** The whole stack for the cell's tooltip: top entry first, one entry per line. */
const stackCellTitle = (stack: string[]): string =>
  stack.length === 0 ? 'empty stack' : stack.slice().reverse().join('\n');

function ExecutedSteps({
  steps,
  trace,
  limit,
  onMore,
}: {
  steps: StructLogStep[];
  trace: FrameStackTrace | null;
  limit: number;
  onMore: () => void;
}) {
  const rows = steps.slice(0, limit);
  return (
    <>
      <div className={opcodeStepWindowStyle} data-testid="opcode-frame-steps">
        {rows.map((step, offset) => {
          const snapshot = trace === null ? null : trace.steps[offset].stack;
          return (
            <div
              key={offset}
              className={opcodeStepRowStyle}
              data-testid="opcode-frame-step-row"
              data-step-index={offset}
            >
              <span className={opcodeFrameIndexStyle}>#{offset + 1}</span>
              <span>pc {step.pc}</span>
              <span>{step.op}</span>
              <span>gas {formatNumber(step.gas)}</span>
              <span>−{formatNumber(step.gasCost)}</span>
              {snapshot !== null && (
                <span
                  className={opcodeFrameStackCellStyle}
                  data-testid="opcode-frame-stack-cell"
                  title={stackCellTitle(snapshot)}
                >
                  {stackCellText(snapshot)}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {trace !== null && trace.truncated && (
        <p className={stateDiffMutedStyle} data-testid="opcode-frame-stack-truncated">
          {`Stack segment capped at ${formatNumber(FRAME_STACK_MAX_STEPS)} steps; showing the first ${formatNumber(FRAME_STACK_MAX_STEPS)} of ${formatNumber(trace.totalSteps)}.`}
        </p>
      )}
      <p className={stateDiffMutedStyle} data-testid="opcode-frame-steps-count">
        {`Showing ${formatNumber(rows.length)} of ${formatNumber(steps.length)} steps`}
      </p>
      {rows.length < steps.length && (
        <div>
          <Button variant="ghost" size="sm" data-testid="opcode-frame-steps-more" onClick={onMore}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}

function FrameDetail({
  chainId,
  txHash,
  blockNumber,
  analysis,
  frame,
}: {
  chainId: number;
  txHash: string;
  blockNumber: number | null;
  analysis: OpcodeTraceAnalysis;
  frame: OpcodeFrame;
}) {
  const [code, setCode] = useState<CodeState>({ phase: 'idle' });
  const [stack, setStack] = useState<StackState>({ phase: 'idle' });
  const [view, setView] = useState<FrameView>('executed');
  const [stepLimit, setStepLimit] = useState(CHUNK_ROWS);
  const [disassemblyLimit, setDisassemblyLimit] = useState(CHUNK_ROWS);
  const [executedOnly, setExecutedOnly] = useState(false);

  // Only frames that ran steps are offered, so their step range is always set.
  const target = codeTarget(frame);
  const trace = stack.phase === 'loaded' ? stack.trace : null;
  const instructions = code.phase === 'loaded' ? code.instructions : null;
  const steps = useMemo(
    () => (trace === null ? analyzedFrameSteps(analysis, frame) : trace.steps),
    [analysis, frame, trace],
  );
  const executedByPc = useMemo(() => {
    const counts = new Map<number, number>();
    for (const step of steps ?? []) counts.set(step.pc, (counts.get(step.pc) ?? 0) + 1);
    return counts;
  }, [steps]);
  const matching = useMemo(
    () =>
      instructions === null || !executedOnly
        ? instructions
        : instructions.filter(instruction => (executedByPc.get(instruction.pc) ?? 0) > 0),
    [instructions, executedOnly, executedByPc],
  );

  const showCode = (codeHex: string, origin: CodeOrigin) => {
    const decoded = disassembleBytecode(codeHex);
    setCode({
      phase: 'loaded',
      instructions: decoded,
      bytes: decoded.reduce((sum, instruction) => sum + instruction.size, 0),
      origin,
    });
    if (decoded.length > 0) setView('disassembly');
  };

  const loadCode = async () => {
    if (target.kind === 'create') {
      showCode(target.code, 'init-code');
      return;
    }
    if (target.kind === 'account') {
      setCode({ phase: 'loading' });
      try {
        const result = await fetchFrameCode(chainId, target.address, blockNumber);
        if (result.code === '0x') setCode({ phase: 'no-code' });
        else showCode(result.code, result.at);
      } catch {
        setCode({ phase: 'error' });
      }
    }
  };

  const loadStack = async () => {
    setStack({ phase: 'loading' });
    try {
      const loaded = await fetchOpcodeStackTrace(chainId, txHash, frame.index);
      setStack({ phase: 'loaded', trace: loaded });
    } catch (err) {
      if (isOpcodeTraceUnsupportedError(err)) setStack({ phase: 'unsupported' });
      else setStack({ phase: 'error', timedOut: err instanceof TimeoutError });
    }
  };

  const disassemblyRows = matching === null ? [] : matching.slice(0, disassemblyLimit);
  const hasDisassembly = instructions !== null && instructions.length > 0;

  return (
    <>
      <div className={opcodeFrameActionsStyle}>
        <div className={opcodeFrameActionRowStyle}>
          {target.kind === 'missing' && (
            <p className={stateDiffMutedStyle} data-testid="opcode-frame-no-target">
              {target.reason}
            </p>
          )}
          {target.kind !== 'missing' && code.phase === 'idle' && (
            <Button
              variant="outline"
              size="sm"
              data-testid="opcode-frame-load-code"
              onClick={() => void loadCode()}
            >
              Load disassembly
            </Button>
          )}
          {code.phase === 'loading' && (
            <span className={stateDiffMutedStyle} data-testid="opcode-frame-code-loading">
              Reading code…
            </span>
          )}
          {code.phase === 'loaded' && (
            <>
              <p className={stateDiffMutedStyle} data-testid="opcode-frame-code-summary">
                {`${formatNumber(code.bytes)} bytes · ${formatNumber(code.instructions.length)} instructions · ${codeOriginText(code.origin, blockNumber)}`}
              </p>
              {code.origin === 'latest' && (
                <p className={replayCaveatStyle} data-testid="opcode-frame-code-caveat">
                  This node could not serve state at the transaction's block; showing the latest
                  code, which may differ from the bytecode that executed.
                </p>
              )}
            </>
          )}
          {code.phase === 'no-code' && target.kind === 'account' && (
            <p className={stateDiffMutedStyle} data-testid="opcode-frame-no-code">
              {`No bytecode at ${shortAddress(target.address)}: the account has no code at this block (precompile, destroyed, or created later).`}
            </p>
          )}
          {code.phase === 'error' && (
            <>
              <p className={stateDiffMutedStyle} data-testid="opcode-frame-code-error">
                Failed to read the frame's code from this RPC.
              </p>
              <Button
                variant="outline"
                size="sm"
                data-testid="opcode-frame-code-retry"
                onClick={() => void loadCode()}
              >
                Retry
              </Button>
            </>
          )}
        </div>
        <div className={opcodeFrameActionRowStyle}>
          {stack.phase === 'idle' && (
            <Button
              variant="outline"
              size="sm"
              data-testid="opcode-frame-load-stack"
              onClick={() => void loadStack()}
            >
              Load stack
            </Button>
          )}
          {stack.phase === 'loading' && (
            <span className={stateDiffMutedStyle} data-testid="opcode-frame-stack-loading">
              Fetching stack trace…
            </span>
          )}
          {stack.phase === 'loaded' && (
            <span className={stateDiffMutedStyle} data-testid="opcode-frame-stack-loaded">
              Stack loaded
            </span>
          )}
          {stack.phase === 'unsupported' && (
            <p className={stateDiffMutedStyle} data-testid="opcode-frame-stack-unsupported">
              {STACK_UNSUPPORTED_TEXT}
            </p>
          )}
          {stack.phase === 'error' && (
            <>
              <p className={stateDiffMutedStyle} data-testid="opcode-frame-stack-error">
                {stack.timedOut
                  ? `This RPC did not return a stack trace within ${OPCODE_STACK_BUDGET_MS / 1000} seconds.`
                  : 'Failed to fetch the stack trace from this RPC.'}
              </p>
              <Button
                variant="outline"
                size="sm"
                data-testid="opcode-frame-stack-retry"
                onClick={() => void loadStack()}
              >
                Retry
              </Button>
            </>
          )}
        </div>
      </div>
      {hasDisassembly && (
        <span className={opcodeFrameViewGroupStyle} role="group" aria-label="Inspector view">
          <button
            type="button"
            className={opcodeFrameViewButtonStyle}
            aria-pressed={view === 'executed'}
            data-testid="opcode-frame-view-executed"
            onClick={() => setView('executed')}
          >
            Executed path
          </button>
          <button
            type="button"
            className={opcodeFrameViewButtonStyle}
            aria-pressed={view === 'disassembly'}
            data-testid="opcode-frame-view-disassembly"
            onClick={() => setView('disassembly')}
          >
            Disassembly
          </button>
        </span>
      )}
      {view === 'executed' ? (
        steps === null ? (
          <p className={stateDiffMutedStyle} data-testid="opcode-frame-steps-unavailable">
            {`Step list is not kept for traces over ${formatNumber(OPCODE_TRACE_MAX_STEPS)} steps; load the stack to inspect the analyzed prefix.`}
          </p>
        ) : (
          <ExecutedSteps
            steps={steps}
            trace={trace}
            limit={stepLimit}
            onMore={() => setStepLimit(limit => limit + CHUNK_ROWS)}
          />
        )
      ) : (
        <div className={opcodeSectionStyle} data-testid="opcode-frame-disassembly">
          <label className={opcodeFrameExecutedLabelStyle}>
            <input
              type="checkbox"
              data-testid="opcode-frame-executed-only"
              checked={executedOnly}
              onChange={event => setExecutedOnly(event.target.checked)}
            />
            Executed only
          </label>
          {matching !== null && matching.length === 0 && (
            <p className={stateDiffMutedStyle} data-testid="opcode-frame-disassembly-empty">
              No executed instructions in this frame at the analyzed step range.
            </p>
          )}
          {matching !== null && matching.length > 0 && (
            <>
              <div className={opcodeStepWindowStyle}>
                {disassemblyRows.map(instruction => {
                  const executed = executedByPc.get(instruction.pc) ?? 0;
                  return (
                    <div
                      key={instruction.pc}
                      className={cx(opcodeStepRowStyle, executed > 0 && opcodeFrameExecutedStyle)}
                      data-testid="opcode-frame-disassembly-row"
                      data-pc={instruction.pc}
                      data-executed={executed > 0 ? 'true' : undefined}
                      title={instructionTitle(instruction)}
                    >
                      <span>pc {instruction.pc}</span>
                      <span>{instruction.op}</span>
                      {instruction.immediate !== null && (
                        <span>
                          {instruction.truncated
                            ? `${instruction.immediate}…`
                            : instruction.immediate}
                        </span>
                      )}
                      {executed > 0 && (
                        <span className={opcodeFrameCountStyle}>×{formatNumber(executed)}</span>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className={stateDiffMutedStyle} data-testid="opcode-frame-disassembly-count">
                {`Showing ${formatNumber(disassemblyRows.length)} of ${formatNumber(matching.length)} instructions`}
              </p>
              {disassemblyRows.length < matching.length && (
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    data-testid="opcode-frame-disassembly-more"
                    onClick={() => setDisassemblyLimit(limit => limit + CHUNK_ROWS)}
                  >
                    Show more
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

export function OpcodeFrameInspector({
  chainId,
  txHash,
  blockNumber,
  analysis,
}: {
  chainId: number;
  txHash: string;
  /** Block the transaction was mined in; frames' code is read at the block before it. */
  blockNumber: number | null;
  analysis: OpcodeTraceAnalysis;
}) {
  const [selectedIndex, setSelectedIndex] = useState(() => defaultFrameIndex(analysis));
  const frame = selectedIndex === null ? null : (analysis.frames[selectedIndex] ?? null);
  if (frame === null) return null;

  return (
    <section className={opcodeSectionStyle} data-testid="opcode-frame-inspector">
      <div className={opcodeFrameTitleRowStyle}>
        <h4 className={opcodeSectionTitleStyle}>Inspect frame</h4>
        <select
          className={opcodeFrameSelectStyle}
          data-testid="opcode-frame-select"
          aria-label="Frame to inspect"
          value={String(frame.index)}
          onChange={event => setSelectedIndex(Number(event.target.value))}
        >
          {analysis.frames
            .filter(candidate => candidate.stepCount > 0)
            .map(candidate => (
              <option key={candidate.index} value={String(candidate.index)}>
                {`${candidate.label} · ${formatNumber(candidate.stepCount)} steps`}
              </option>
            ))}
        </select>
      </div>
      {/* Keyed by frame: switching frames remounts the detail, so every per-frame state resets
          and a late result of the previous frame lands on an unmounted component. */}
      <FrameDetail
        key={frame.index}
        chainId={chainId}
        txHash={txHash}
        blockNumber={blockNumber}
        analysis={analysis}
        frame={frame}
      />
    </section>
  );
}
