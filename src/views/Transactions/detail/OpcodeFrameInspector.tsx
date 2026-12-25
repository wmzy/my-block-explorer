import { useMemo, useState } from 'react';
import { cx } from '@linaria/core';

import { Button } from '@/components/ui/Button';
import { shortAddress } from '@/components/ui/EnsInline';
import { t, useLocale } from '@/i18n';
import { localizedOpcodeDescription } from '@/i18n/opcodes/describe';
import {
  fetchFrameSourceMap,
  FRAME_SOURCE_MAP_BUDGET_MS,
  type FrameSourceMapData,
} from '@/services/contractSourceMap';
import { disassembleBytecode, type DisassemblyInstruction } from '@/util/evmDisassemble';
import { isBackendUnreachable } from '@/util/http';
import { mapInstructionsToSources, type FrameSourceLocation } from '@/util/sourceMap';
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
  opcodeFrameSourceCellStyle,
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

type SourceMapState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'loaded'; data: FrameSourceMapData }
  | { phase: 'unavailable'; reason: 'none' | 'no-target' }
  | { phase: 'error'; timedOut: boolean; offline: boolean };

/** What a frame's bytecode is read from. */
type CodeTarget =
  | { kind: 'create'; code: string; address: string | null }
  | { kind: 'account'; address: string }
  | { kind: 'missing'; reason: string };

type FrameView = 'executed' | 'disassembly';

const codeTarget = (frame: OpcodeFrame): CodeTarget => {
  if (frame.callType === 'CREATE' || frame.callType === 'CREATE2') {
    return frame.input === null
      ? { kind: 'missing', reason: t('txCards.opcode.frame.noInitCode') }
      : { kind: 'create', code: frame.input, address: frame.to };
  }
  return frame.to === null
    ? { kind: 'missing', reason: t('txCards.opcode.frame.noTarget') }
    : { kind: 'account', address: frame.to };
};

const codeOriginText = (origin: CodeOrigin, blockNumber: number | null): string => {
  switch (origin) {
    case 'init-code':
      return t('txCards.opcode.frame.origin.initCode');
    case 'prior-block':
      return blockNumber === null
        ? t('txCards.opcode.frame.origin.priorBlockUnknown')
        : t('txCards.opcode.frame.origin.priorBlock', { block: blockNumber - 1 });
    case 'block':
      return t('txCards.opcode.frame.origin.block', { block: String(blockNumber) });
    case 'latest':
      return t('txCards.opcode.frame.origin.latest');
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
  const description = localizedOpcodeDescription(instruction.description, instruction.op);
  if (description === null) {
    return instruction.truncated ? t('txCards.opcode.frame.truncatedTitle') : undefined;
  }
  return instruction.truncated
    ? t('txCards.opcode.frame.instructionTitleTruncated', {
        description,
        note: t('txCards.opcode.frame.truncatedTitle'),
      })
    : description;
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
  stack.length === 0 ? t('txCards.opcode.frame.emptyStack') : stack.slice().reverse().join('\n');

const sourceCellLabel = (location: FrameSourceLocation): string => {
  const slash = location.file.lastIndexOf('/');
  const file = slash >= 0 ? location.file.slice(slash + 1) : location.file;
  return `${file}:${location.line}`;
};

const sourceCellTitle = (location: FrameSourceLocation): string =>
  `${location.file}:${location.line}:${location.column}\n${location.snippet}`;

function SourceLocationCell({ location }: { location: FrameSourceLocation | null }) {
  if (location === null) return null;
  return (
    <span
      className={opcodeFrameSourceCellStyle}
      data-testid="opcode-frame-source-location"
      data-source-file={location.file}
      data-source-line={location.line}
      title={sourceCellTitle(location)}
    >
      {sourceCellLabel(location)}
    </span>
  );
}

function ExecutedSteps({
  steps,
  trace,
  limit,
  onMore,
  locations,
}: {
  steps: StructLogStep[];
  trace: FrameStackTrace | null;
  limit: number;
  onMore: () => void;
  locations: ReadonlyMap<number, FrameSourceLocation> | null;
}) {
  useLocale();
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
              <span>{t('txCards.opcode.step.pc', { pc: step.pc })}</span>
              <span>{step.op}</span>
              <span>{t('txCards.opcode.step.gas', { gas: formatNumber(step.gas) })}</span>
              <span>−{formatNumber(step.gasCost)}</span>
              <SourceLocationCell location={locations?.get(step.pc) ?? null} />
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
          {t('txCards.opcode.frame.stackTruncated', {
            cap: formatNumber(FRAME_STACK_MAX_STEPS),
            total: formatNumber(trace.totalSteps),
          })}
        </p>
      )}
      <p className={stateDiffMutedStyle} data-testid="opcode-frame-steps-count">
        {t('txCards.opcode.frame.showingSteps', {
          shown: formatNumber(rows.length),
          total: formatNumber(steps.length),
        })}
      </p>
      {rows.length < steps.length && (
        <div>
          <Button variant="ghost" size="sm" data-testid="opcode-frame-steps-more" onClick={onMore}>
            {t('txCards.opcode.showMore')}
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
  useLocale();
  const [code, setCode] = useState<CodeState>({ phase: 'idle' });
  const [stack, setStack] = useState<StackState>({ phase: 'idle' });
  const [sourceMap, setSourceMap] = useState<SourceMapState>({ phase: 'idle' });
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
  const sourceLocations = useMemo(() => {
    if (sourceMap.phase !== 'loaded' || instructions === null) return null;
    return mapInstructionsToSources(
      instructions,
      sourceMap.data.sourceMap,
      sourceMap.data.sourceIds,
      sourceMap.data.sources,
    );
  }, [sourceMap, instructions]);

  const loadSourceMap = async () => {
    if (target.kind === 'missing') return;
    const address = target.address;
    if (address === null) {
      setSourceMap({ phase: 'unavailable', reason: 'no-target' });
      return;
    }
    setSourceMap({ phase: 'loading' });
    try {
      const data = await fetchFrameSourceMap(
        chainId,
        address,
        target.kind === 'create' ? 'creation' : 'runtime',
      );
      setSourceMap(data === null ? { phase: 'unavailable', reason: 'none' } : { phase: 'loaded', data });
    } catch (error) {
      setSourceMap({
        phase: 'error',
        timedOut: error instanceof TimeoutError,
        offline: isBackendUnreachable(error),
      });
    }
  };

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
      void loadSourceMap();
      return;
    }
    if (target.kind === 'account') {
      setCode({ phase: 'loading' });
      try {
        const result = await fetchFrameCode(chainId, target.address, blockNumber);
        if (result.code === '0x') setCode({ phase: 'no-code' });
        else {
          showCode(result.code, result.at);
          void loadSourceMap();
        }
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
              {t('txCards.opcode.frame.loadDisassembly')}
            </Button>
          )}
          {code.phase === 'loading' && (
            <span className={stateDiffMutedStyle} data-testid="opcode-frame-code-loading">
              {t('txCards.opcode.frame.readingCode')}
            </span>
          )}
          {code.phase === 'loaded' && (
            <>
              <p className={stateDiffMutedStyle} data-testid="opcode-frame-code-summary">
                {t('txCards.opcode.frame.codeSummary', {
                  bytes: formatNumber(code.bytes),
                  instructions: formatNumber(code.instructions.length),
                  origin: codeOriginText(code.origin, blockNumber),
                })}
              </p>
              {code.origin === 'latest' && (
                <p className={replayCaveatStyle} data-testid="opcode-frame-code-caveat">
                  {t('txCards.opcode.frame.latestCodeCaveat')}
                </p>
              )}
            </>
          )}
          {code.phase === 'no-code' && target.kind === 'account' && (
            <p className={stateDiffMutedStyle} data-testid="opcode-frame-no-code">
              {t('txCards.opcode.frame.noCode', { address: shortAddress(target.address) })}
            </p>
          )}
          {code.phase === 'error' && (
            <>
              <p className={stateDiffMutedStyle} data-testid="opcode-frame-code-error">
                {t('txCards.opcode.frame.codeFailed')}
              </p>
              <Button
                variant="outline"
                size="sm"
                data-testid="opcode-frame-code-retry"
                onClick={() => void loadCode()}
              >
                {t('common.retry')}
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
              {t('txCards.opcode.frame.loadStack')}
            </Button>
          )}
          {stack.phase === 'loading' && (
            <span className={stateDiffMutedStyle} data-testid="opcode-frame-stack-loading">
              {t('txCards.opcode.frame.fetchingStack')}
            </span>
          )}
          {stack.phase === 'loaded' && (
            <span className={stateDiffMutedStyle} data-testid="opcode-frame-stack-loaded">
              {t('txCards.opcode.frame.stackLoaded')}
            </span>
          )}
          {stack.phase === 'unsupported' && (
            <p className={stateDiffMutedStyle} data-testid="opcode-frame-stack-unsupported">
              {t('txCards.opcode.frame.stackUnsupported')}
            </p>
          )}
          {stack.phase === 'error' && (
            <>
              <p className={stateDiffMutedStyle} data-testid="opcode-frame-stack-error">
                {stack.timedOut
                  ? t('txCards.opcode.frame.stackTimeout', {
                      seconds: OPCODE_STACK_BUDGET_MS / 1000,
                    })
                  : t('txCards.opcode.frame.stackFailed')}
              </p>
              <Button
                variant="outline"
                size="sm"
                data-testid="opcode-frame-stack-retry"
                onClick={() => void loadStack()}
              >
                {t('common.retry')}
              </Button>
            </>
          )}
        </div>
      </div>
      {code.phase === 'loaded' && sourceMap.phase === 'loading' && (
        <p className={stateDiffMutedStyle} data-testid="opcode-frame-source-map-loading">
          {t('txCards.opcode.frame.sourceMapLoading')}
        </p>
      )}
      {code.phase === 'loaded' && sourceMap.phase === 'unavailable' && (
        <p className={stateDiffMutedStyle} data-testid="opcode-frame-source-map-unavailable">
          {sourceMap.reason === 'no-target'
            ? t('txCards.opcode.frame.sourceMapNoTarget')
            : t('txCards.opcode.frame.sourceMapUnavailable')}
        </p>
      )}
      {code.phase === 'loaded' && sourceMap.phase === 'error' && (
        <div className={opcodeFrameActionRowStyle}>
          <p className={stateDiffMutedStyle} data-testid="opcode-frame-source-map-error">
            {sourceMap.offline
              ? t('txCards.opcode.frame.sourceMapOffline')
              : sourceMap.timedOut
                ? t('txCards.opcode.frame.sourceMapTimeout', {
                    seconds: FRAME_SOURCE_MAP_BUDGET_MS / 1000,
                  })
                : t('txCards.opcode.frame.sourceMapFailed')}
          </p>
          <Button
            variant="outline"
            size="sm"
            data-testid="opcode-frame-source-map-retry"
            onClick={() => void loadSourceMap()}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}
      {code.phase === 'loaded' && sourceMap.phase === 'loaded' && sourceLocations !== null && (
        <>
          {instructions !== null && instructions.length > 0 && sourceLocations.size === 0 && (
            <p className={stateDiffMutedStyle} data-testid="opcode-frame-source-map-unmapped">
              {t('txCards.opcode.frame.sourceMapUnmapped')}
            </p>
          )}
          {code.origin === 'latest' && (
            <p className={replayCaveatStyle} data-testid="opcode-frame-source-map-latest-caveat">
              {t('txCards.opcode.frame.sourceMapLatestCaveat')}
            </p>
          )}
        </>
      )}
      {hasDisassembly && (
        <span
          className={opcodeFrameViewGroupStyle}
          role="group"
          aria-label={t('txCards.opcode.frame.viewGroupLabel')}
        >
          <button
            type="button"
            className={opcodeFrameViewButtonStyle}
            aria-pressed={view === 'executed'}
            data-testid="opcode-frame-view-executed"
            onClick={() => setView('executed')}
          >
            {t('txCards.opcode.frame.viewExecuted')}
          </button>
          <button
            type="button"
            className={opcodeFrameViewButtonStyle}
            aria-pressed={view === 'disassembly'}
            data-testid="opcode-frame-view-disassembly"
            onClick={() => setView('disassembly')}
          >
            {t('txCards.opcode.frame.viewDisassembly')}
          </button>
        </span>
      )}
      {view === 'executed' ? (
        steps === null ? (
          <p className={stateDiffMutedStyle} data-testid="opcode-frame-steps-unavailable">
            {t('txCards.opcode.frame.stepsUnavailable', {
              max: formatNumber(OPCODE_TRACE_MAX_STEPS),
            })}
          </p>
        ) : (
          <ExecutedSteps
            steps={steps}
            trace={trace}
            limit={stepLimit}
            onMore={() => setStepLimit(limit => limit + CHUNK_ROWS)}
            locations={sourceLocations}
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
            {t('txCards.opcode.frame.executedOnly')}
          </label>
          {matching !== null && matching.length === 0 && (
            <p className={stateDiffMutedStyle} data-testid="opcode-frame-disassembly-empty">
              {t('txCards.opcode.frame.disassemblyEmpty')}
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
                      <span>{t('txCards.opcode.step.pc', { pc: instruction.pc })}</span>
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
                      <SourceLocationCell location={sourceLocations?.get(instruction.pc) ?? null} />
                    </div>
                  );
                })}
              </div>
              <p className={stateDiffMutedStyle} data-testid="opcode-frame-disassembly-count">
                {t('txCards.opcode.frame.showingInstructions', {
                  shown: formatNumber(disassemblyRows.length),
                  total: formatNumber(matching.length),
                })}
              </p>
              {disassemblyRows.length < matching.length && (
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    data-testid="opcode-frame-disassembly-more"
                    onClick={() => setDisassemblyLimit(limit => limit + CHUNK_ROWS)}
                  >
                    {t('txCards.opcode.showMore')}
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
  useLocale();
  const [selectedIndex, setSelectedIndex] = useState(() => defaultFrameIndex(analysis));
  const frame = selectedIndex === null ? null : (analysis.frames[selectedIndex] ?? null);
  if (frame === null) return null;

  return (
    <section className={opcodeSectionStyle} data-testid="opcode-frame-inspector">
      <div className={opcodeFrameTitleRowStyle}>
        <h4 className={opcodeSectionTitleStyle}>{t('txCards.opcode.frame.inspectTitle')}</h4>
        <select
          className={opcodeFrameSelectStyle}
          data-testid="opcode-frame-select"
          aria-label={t('txCards.opcode.frame.frameToInspectLabel')}
          value={String(frame.index)}
          onChange={event => setSelectedIndex(Number(event.target.value))}
        >
          {analysis.frames
            .filter(candidate => candidate.stepCount > 0)
            .map(candidate => (
              <option key={candidate.index} value={String(candidate.index)}>
                {t('txCards.opcode.frame.option', {
                  label: candidate.label,
                  count: formatNumber(candidate.stepCount),
                })}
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
