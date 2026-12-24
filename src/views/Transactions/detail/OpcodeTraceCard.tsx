import { useCallback, useState } from 'react';
import { cx } from '@linaria/core';

import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import {
  LazyCollapsibleHeader,
  lazyHeaderMetaStyle,
  lazyHeaderTitleRowStyle,
} from '@/components/ui/LazyCollapsibleHeader';
import { formatNumber, formatPercentage } from '@/util/format';
import type { FailedFramePc, OpcodeTraceAnalysis } from '@/util/opcodeTrace';
import {
  fetchOpcodeTrace,
  isOpcodeTraceUnsupportedError,
  OPCODE_TRACE_BUDGET_MS,
} from '@/util/opcodeTraceRpc';
import { useLazyExpand } from '@/util/useLazyExpand';
import { TimeoutError } from '@/util/withTimeout';

import { OpcodeFrameInspector } from './OpcodeFrameInspector';
import {
  opcodeFailedErrorStyle,
  opcodeFailedItemStyle,
  opcodeMonoButtonStyle,
  opcodeMonoStyle,
  opcodePartialLineStyle,
  opcodeSectionStyle,
  opcodeSectionTitleStyle,
  opcodeStepRowStyle,
  opcodeStepTargetStyle,
  opcodeStepWindowStyle,
  replayCaveatStyle,
  stackStyle,
  stateDiffMutedStyle,
} from './styles';

const VISIBLE_OPCODE_ROWS = 20;
const STEP_WINDOW_ROWS = 12;

const UNSUPPORTED_TEXT =
  'Opcode trace not supported by this RPC — the endpoint does not implement debug_traceTransaction with the default struct logger. Everything else on this page is unaffected.';
const EMPTY_TEXT =
  'No opcode steps reported by this node. A plain value transfer runs no bytecode; Anvil only records opcode steps when started with --steps-tracing.';
const NO_CALLTRACER_TEXT =
  'Call frames could not be aligned with the call tracer — frame labels are inferred from depth and call gas may include forwarded amounts.';

type CardState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'loaded'; analysis: OpcodeTraceAnalysis }
  | { phase: 'unsupported' }
  | { phase: 'error'; timedOut: boolean };

/** The open step window: a failed frame plus the step that failed. */
type OpenWindow = { frameIndex: number; stepIndex: number };

const headerMetaText = (analysis: OpcodeTraceAnalysis): string => {
  const framesWithSteps = analysis.frames.filter(frame => frame.stepCount > 0).length;
  const parts = [`${formatNumber(analysis.totalSteps)} steps`, `${framesWithSteps} frames`];
  if (analysis.failedFrames.length > 0) parts.push(`${analysis.failedFrames.length} failed`);
  if (analysis.partial) parts.push('partial');
  return parts.join(' · ');
};

const failedPcLabel = (frame: FailedFramePc): string =>
  `${frame.fromLastStep ? 'last step' : 'revert'}: pc ${frame.pc}${
    frame.op === null ? '' : ` · ${frame.op}`
  }`;

function StepWindow({ analysis, target }: { analysis: OpcodeTraceAnalysis; target: OpenWindow }) {
  const firstStep = analysis.frames[target.frameIndex]?.firstStep ?? 0;
  const start = Math.max(firstStep, target.stepIndex - (STEP_WINDOW_ROWS - 1));
  return (
    <div className={opcodeStepWindowStyle} data-testid="opcode-step-window">
      {analysis.steps.slice(start, target.stepIndex + 1).map((step, offset) => {
        const isTarget = start + offset === target.stepIndex;
        return (
          <div
            key={start + offset}
            className={cx(opcodeStepRowStyle, isTarget && opcodeStepTargetStyle)}
            data-testid="opcode-step-row"
            data-target={isTarget ? 'true' : undefined}
          >
            <span>pc {step.pc}</span>
            <span>{step.op}</span>
            <span>gas {formatNumber(step.gas)}</span>
            <span>−{formatNumber(step.gasCost)}</span>
            <span>depth {step.depth}</span>
          </div>
        );
      })}
    </div>
  );
}

function FailedFrameItem({
  frame,
  analysis,
  selected,
  onSelect,
}: {
  frame: FailedFramePc;
  analysis: OpcodeTraceAnalysis;
  selected: OpenWindow | null;
  onSelect: (next: OpenWindow | null) => void;
}) {
  const stepIndex = frame.stepIndex;
  const open =
    selected !== null &&
    selected.frameIndex === frame.frameIndex &&
    selected.stepIndex === stepIndex;
  const canOpen = frame.pc !== null && !analysis.partial && stepIndex !== null;
  const toggleWindow = () => {
    onSelect(open || stepIndex === null ? null : { frameIndex: frame.frameIndex, stepIndex });
  };
  return (
    <div className={opcodeFailedItemStyle} data-testid="opcode-failed-frame">
      <span className={opcodeMonoStyle}>{frame.frameLabel}</span>
      <span className={opcodeFailedErrorStyle}>
        {frame.revertReason ?? frame.error ?? 'failed'}
      </span>
      {frame.pc === null && <span className={stateDiffMutedStyle}>no steps recorded</span>}
      {frame.pc !== null && !canOpen && (
        <span className={opcodeMonoStyle}>{failedPcLabel(frame)}</span>
      )}
      {canOpen && (
        <button
          type="button"
          className={opcodeMonoButtonStyle}
          data-testid="opcode-failed-pc"
          aria-expanded={open}
          onClick={toggleWindow}
        >
          {failedPcLabel(frame)}
        </button>
      )}
      {open && selected !== null && <StepWindow analysis={analysis} target={selected} />}
    </div>
  );
}

function OpcodeTraceBody({
  chainId,
  txHash,
  blockNumber,
  analysis,
  selected,
  onSelect,
}: {
  chainId: number;
  txHash: string;
  blockNumber: number | null;
  analysis: OpcodeTraceAnalysis;
  selected: OpenWindow | null;
  onSelect: (next: OpenWindow | null) => void;
}) {
  return (
    <div className={stackStyle}>
      {analysis.partial && (
        <p className={opcodePartialLineStyle} data-testid="opcode-trace-partial">
          <Badge variant="warning" size="sm">
            partial
          </Badge>
          <span>{`Showing the first ${formatNumber(analysis.analyzedSteps)} of ${formatNumber(analysis.totalSteps)} steps; aggregates cover the analyzed prefix only.`}</span>
        </p>
      )}
      {analysis.failedFrames.length > 0 && (
        <section className={opcodeSectionStyle}>
          <h4 className={opcodeSectionTitleStyle}>Failed frames</h4>
          {analysis.failedFrames.map(frame => (
            <FailedFrameItem
              key={frame.frameIndex}
              frame={frame}
              analysis={analysis}
              selected={selected}
              onSelect={onSelect}
            />
          ))}
        </section>
      )}
      <OpcodeFrameInspector
        chainId={chainId}
        txHash={txHash}
        blockNumber={blockNumber}
        analysis={analysis}
      />
      <section className={opcodeSectionStyle} data-testid="opcode-gas-table">
        <h4 className={opcodeSectionTitleStyle}>Gas by opcode</h4>
        <DataTable ariaLabel="Gas by opcode">
          <thead>
            <tr>
              <th>Opcode</th>
              <th>Count</th>
              <th>Gas</th>
              <th>Share</th>
            </tr>
          </thead>
          <tbody>
            {analysis.opcodeGas.slice(0, VISIBLE_OPCODE_ROWS).map(row => (
              <tr key={row.op} data-testid="opcode-gas-row">
                <td className={opcodeMonoStyle}>{row.op}</td>
                <td>{formatNumber(row.count)}</td>
                <td>{formatNumber(row.gas)}</td>
                <td>{formatPercentage(row.share * 100, 1)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
        {analysis.opcodeGas.length > VISIBLE_OPCODE_ROWS && (
          <p className={stateDiffMutedStyle} data-testid="opcode-gas-more">
            {`Showing top ${VISIBLE_OPCODE_ROWS} of ${analysis.opcodeGas.length} opcodes by gas.`}
          </p>
        )}
      </section>
      {analysis.hotPcs.length > 0 && (
        <section className={opcodeSectionStyle} data-testid="opcode-hot-pcs">
          <h4 className={opcodeSectionTitleStyle}>Hot PCs</h4>
          <DataTable ariaLabel="Hot PCs">
            <thead>
              <tr>
                <th>Frame</th>
                <th>PC</th>
                <th>Opcode</th>
                <th>Count</th>
                <th>Gas</th>
              </tr>
            </thead>
            <tbody>
              {analysis.hotPcs.map(row => (
                <tr key={`${row.frameIndex}:${row.pc}`} data-testid="opcode-hot-pc-row">
                  <td className={opcodeMonoStyle} title={row.frameLabel}>
                    {row.frameLabel}
                  </td>
                  <td>{row.pc}</td>
                  <td className={opcodeMonoStyle}>{row.op}</td>
                  <td>{formatNumber(row.count)}</td>
                  <td>{formatNumber(row.gas)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </section>
      )}
      <p className={replayCaveatStyle} data-testid="opcode-trace-caveat">
        Gas is each opcode's own charge reported by the node's struct logger; gas forwarded by call
        opcodes is excluded so it is not counted twice. Intrinsic transaction gas and gas refunds
        are not part of this table.
      </p>
      {!analysis.callTracerAvailable && (
        <p className={stateDiffMutedStyle} data-testid="opcode-trace-no-calltracer">
          {NO_CALLTRACER_TEXT}
        </p>
      )}
    </div>
  );
}

export function OpcodeTraceCard({
  chainId,
  txHash,
  blockNumber = null,
}: {
  chainId: number;
  txHash: string;
  /** Block the transaction was mined in; null while unknown. Frames' code is read before it. */
  blockNumber?: number | null;
}) {
  const [state, setState] = useState<CardState>({ phase: 'idle' });
  const [selected, setSelected] = useState<OpenWindow | null>(null);

  const {
    expanded,
    toggle: handleToggle,
    handleKeyDown,
    claim,
    isCurrent,
  } = useLazyExpand(`${chainId}:${txHash}`, {
    onFirstExpand: () => {
      void runFetch();
    },
    onReset: () => {
      setState({ phase: 'idle' });
      setSelected(null);
    },
  });

  const runFetch = useCallback(async () => {
    const seq = claim();
    setState({ phase: 'loading' });
    setSelected(null);
    try {
      const analysis = await fetchOpcodeTrace(chainId, txHash);
      if (!isCurrent(seq)) return;
      setState({ phase: 'loaded', analysis });
    } catch (err) {
      if (!isCurrent(seq)) return;
      if (isOpcodeTraceUnsupportedError(err)) setState({ phase: 'unsupported' });
      else setState({ phase: 'error', timedOut: err instanceof TimeoutError });
    }
  }, [chainId, txHash, claim, isCurrent]);

  const analysis = state.phase === 'loaded' ? state.analysis : null;
  const headerMeta = analysis === null ? null : headerMetaText(analysis);

  return (
    <Card>
      <CardHeader>
        <LazyCollapsibleHeader
          expanded={expanded}
          onToggle={handleToggle}
          onKeyDown={handleKeyDown}
          testId="opcode-trace-header"
        >
          <div className={lazyHeaderTitleRowStyle}>
            <CardTitle>Opcodes &amp; Gas</CardTitle>
            {headerMeta !== null && <span className={lazyHeaderMetaStyle}>{headerMeta}</span>}
          </div>
        </LazyCollapsibleHeader>
      </CardHeader>
      {expanded && (
        <CardContent>
          {state.phase === 'loading' && (
            <p className={stateDiffMutedStyle}>Fetching opcode trace…</p>
          )}
          {state.phase === 'unsupported' && (
            <p className={stateDiffMutedStyle} data-testid="opcode-trace-unsupported">
              {UNSUPPORTED_TEXT}
            </p>
          )}
          {analysis !== null && analysis.totalSteps === 0 && (
            <p className={stateDiffMutedStyle} data-testid="opcode-trace-empty">
              {EMPTY_TEXT}
            </p>
          )}
          {state.phase === 'error' && (
            <ErrorState
              message={
                state.timedOut
                  ? `This RPC did not return an opcode trace within ${OPCODE_TRACE_BUDGET_MS / 1000} seconds.`
                  : 'Failed to fetch the opcode trace from this RPC.'
              }
              onRetry={() => void runFetch()}
            />
          )}
          {analysis !== null && analysis.totalSteps > 0 && (
            <OpcodeTraceBody
              chainId={chainId}
              txHash={txHash}
              blockNumber={blockNumber}
              analysis={analysis}
              selected={selected}
              onSelect={setSelected}
            />
          )}
        </CardContent>
      )}
    </Card>
  );
}
