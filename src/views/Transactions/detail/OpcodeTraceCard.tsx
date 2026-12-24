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
import { t, useLocale } from '@/i18n';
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
  let meta = t('txCards.opcode.metaJoin', {
    first: t('txCards.opcode.metaSteps', { count: formatNumber(analysis.totalSteps) }),
    second: t('txCards.opcode.metaFrames', { count: framesWithSteps }),
  });
  if (analysis.failedFrames.length > 0) {
    meta = t('txCards.opcode.metaJoin', {
      first: meta,
      second: t('txCards.opcode.metaFailed', { count: analysis.failedFrames.length }),
    });
  }
  if (analysis.partial) {
    meta = t('txCards.opcode.metaJoin', {
      first: meta,
      second: t('coverage.word.partial'),
    });
  }
  return meta;
};

const failedPcLabel = (frame: FailedFramePc): string => {
  const pc = String(frame.pc);
  if (frame.fromLastStep) {
    return frame.op === null
      ? t('txCards.opcode.lastStepPcOnly', { pc })
      : t('txCards.opcode.lastStepPc', { pc, op: frame.op });
  }
  return frame.op === null
    ? t('txCards.opcode.revertPcOnly', { pc })
    : t('txCards.opcode.revertPc', { pc, op: frame.op });
};

function StepWindow({ analysis, target }: { analysis: OpcodeTraceAnalysis; target: OpenWindow }) {
  useLocale();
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
            <span>{t('txCards.opcode.step.pc', { pc: step.pc })}</span>
            <span>{step.op}</span>
            <span>{t('txCards.opcode.step.gas', { gas: formatNumber(step.gas) })}</span>
            <span>−{formatNumber(step.gasCost)}</span>
            <span>{t('txCards.opcode.step.depth', { depth: step.depth })}</span>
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
  useLocale();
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
        {frame.revertReason ?? frame.error ?? t('txCards.opcode.failedFallback')}
      </span>
      {frame.pc === null && (
        <span className={stateDiffMutedStyle}>{t('txCards.opcode.noStepsRecorded')}</span>
      )}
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
  useLocale();
  return (
    <div className={stackStyle}>
      {analysis.partial && (
        <p className={opcodePartialLineStyle} data-testid="opcode-trace-partial">
          <Badge variant="warning" size="sm">
            {t('coverage.word.partial')}
          </Badge>
          <span>
            {t('txCards.opcode.partialNote', {
              analyzed: formatNumber(analysis.analyzedSteps),
              total: formatNumber(analysis.totalSteps),
            })}
          </span>
        </p>
      )}
      {analysis.failedFrames.length > 0 && (
        <section className={opcodeSectionStyle}>
          <h4 className={opcodeSectionTitleStyle}>{t('txCards.opcode.failedFramesTitle')}</h4>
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
        <h4 className={opcodeSectionTitleStyle}>{t('txCards.opcode.gasByOpcodeTitle')}</h4>
        <DataTable ariaLabel={t('txCards.opcode.gasByOpcodeTitle')}>
          <thead>
            <tr>
              <th>{t('txCards.col.opcode')}</th>
              <th>{t('txCards.col.count')}</th>
              <th>{t('txCards.col.gas')}</th>
              <th>{t('txCards.col.share')}</th>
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
            {t('txCards.opcode.moreOpcodes', {
              shown: VISIBLE_OPCODE_ROWS,
              total: analysis.opcodeGas.length,
            })}
          </p>
        )}
      </section>
      {analysis.hotPcs.length > 0 && (
        <section className={opcodeSectionStyle} data-testid="opcode-hot-pcs">
          <h4 className={opcodeSectionTitleStyle}>{t('txCards.opcode.hotPcsTitle')}</h4>
          <DataTable ariaLabel={t('txCards.opcode.hotPcsTitle')}>
            <thead>
              <tr>
                <th>{t('txCards.col.frame')}</th>
                <th>{t('txCards.col.pc')}</th>
                <th>{t('txCards.col.opcode')}</th>
                <th>{t('txCards.col.count')}</th>
                <th>{t('txCards.col.gas')}</th>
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
        {t('txCards.opcode.caveat')}
      </p>
      {!analysis.callTracerAvailable && (
        <p className={stateDiffMutedStyle} data-testid="opcode-trace-no-calltracer">
          {t('txCards.opcode.noCallTracer')}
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
  useLocale();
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
            <CardTitle>{t('txCards.opcode.title')}</CardTitle>
            {headerMeta !== null && <span className={lazyHeaderMetaStyle}>{headerMeta}</span>}
          </div>
        </LazyCollapsibleHeader>
      </CardHeader>
      {expanded && (
        <CardContent>
          {state.phase === 'loading' && (
            <p className={stateDiffMutedStyle}>{t('txCards.opcode.fetching')}</p>
          )}
          {state.phase === 'unsupported' && (
            <p className={stateDiffMutedStyle} data-testid="opcode-trace-unsupported">
              {t('txCards.opcode.unsupported')}
            </p>
          )}
          {analysis !== null && analysis.totalSteps === 0 && (
            <p className={stateDiffMutedStyle} data-testid="opcode-trace-empty">
              {t('txCards.opcode.empty')}
            </p>
          )}
          {state.phase === 'error' && (
            <ErrorState
              message={
                state.timedOut
                  ? t('txCards.opcode.timeout', { seconds: OPCODE_TRACE_BUDGET_MS / 1000 })
                  : t('txCards.opcode.fetchFailed')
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
