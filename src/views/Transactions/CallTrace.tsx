import { css } from '@linaria/core';
import { useCallback, useMemo, useState } from 'react';

import { CallTypeBadge } from '@/components/CallTypeBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { ErrorState } from '@/components/ui/ErrorState';
import {
  LazyCollapsibleHeader,
  lazyHeaderMetaStyle,
  lazyHeaderTitleRowStyle,
} from '@/components/ui/LazyCollapsibleHeader';
import { getChainSymbol, getNativeDecimals } from '@/config/chains';
import { HEX_ADDRESS_RE } from '@/util/address';
import { fetchCallTraceTree } from '@/util/callTraceRpc';
import { formatNumber, formatPercentage, formatValue } from '@/util/format';
import {
  collectTraceAbiTargets,
  decodeTrace,
  TRACE_CREATE_TYPES,
  type DecodedFrameCall,
  type DecodedTraceNode,
  type TraceAbiCandidate,
} from '@/util/traceDecode';
import {
  countFailedCalls,
  countNodes,
  isTraceUnsupportedError,
  maxDepth,
  type CallTraceNode,
} from '@/util/traceFormat';
import { useLazyExpand } from '@/util/useLazyExpand';
import { truncatedAddress } from '@/views/Transactions/methodColumn';
import { resolveTraceAbis, TRACE_ABI_BUDGET_MS } from '@/views/Transactions/traceAbi';

const statusTextStyle = css`
  margin: 0;
  color: var(--haze-color-text-muted);
`;

const traceToolbarStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2) var(--haze-space-3);
  flex-wrap: wrap;
  margin-bottom: var(--haze-space-2);
`;

const traceModeButtonStyle = css`
  padding: var(--haze-space-1) var(--haze-space-3);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  background: transparent;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  cursor: pointer;

  &[aria-pressed='true'] {
    color: var(--haze-color-primary);
    border-color: var(--haze-color-primary);
  }

  &:hover {
    background: var(--haze-color-bg-elevated);
  }
`;

const traceTreeStyle = css`
  overflow-x: auto;
  font-size: var(--haze-text-xs);
`;

const traceRowStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
  font-family: var(--haze-font-mono);
`;

const traceMutedStyle = css`
  color: var(--haze-color-text-muted);
`;

const traceChildrenStyle = css`
  margin-left: var(--haze-space-2);
  padding-left: var(--haze-space-4);
  border-left: 1px solid var(--haze-color-border);
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
`;

const traceNodeStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
`;

const traceErrorStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-danger);
  word-break: break-all;
`;

const traceDecodedCallStyle = css`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--haze-space-1);
  min-width: 0;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  overflow-wrap: anywhere;
`;

const traceDecodedArgStyle = css`
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
`;

const traceArgPathStyle = css`
  color: var(--haze-color-text-muted);
`;

const traceNestedRefStyle = css`
  color: var(--haze-color-primary);
  white-space: nowrap;
`;

const traceAbiChipStyle = css`
  padding: 0 var(--haze-space-1);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  font-size: 10px;
  line-height: 16px;
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

const traceReturnValuesStyle = css`
  min-width: 0;
  color: var(--haze-color-text-secondary);
  overflow-wrap: anywhere;
`;

const MAX_INLINE_VALUE = 24;

const shortenValue = (value: string): string =>
  value.length > MAX_INLINE_VALUE ? `${value.slice(0, 10)}…${value.slice(-8)}` : value;

const gasShareLabel = (nodeGasUsed: bigint, txGasUsed: bigint): string => {
  if (txGasUsed === 0n) return '';
  const percent = (Number(nodeGasUsed) / Number(txGasUsed)) * 100;
  return formatPercentage(percent, 1);
};

function DecodedArgValue({ value }: { value: string }) {
  const display = HEX_ADDRESS_RE.test(value) ? truncatedAddress(value) : shortenValue(value);
  if (display === value) return <span>{display}</span>;
  return <span title={value}>{display}</span>;
}

function DecodedCallLine({ call, ambiguous }: { call: DecodedFrameCall; ambiguous: boolean }) {
  const showChip = ambiguous || call.abiKind !== 'verified';
  return (
    <div data-testid="trace-decoded-call" className={traceDecodedCallStyle}>
      <span>{`${call.functionName}(`}</span>
      {call.args.map((arg, index) => (
        <span key={`${arg.path}#${index}`} className={traceDecodedArgStyle}>
          {index > 0 && ', '}
          <span className={traceArgPathStyle}>{`${arg.path}: `}</span>
          <DecodedArgValue value={arg.value} />
          {arg.childIndex !== null && (
            <span data-testid="trace-nested-ref" className={traceNestedRefStyle} title={arg.value}>
              {` → call #${arg.childIndex}`}
            </span>
          )}
        </span>
      ))}
      <span>)</span>
      {showChip && (
        <span data-testid="trace-abi-chip" className={traceAbiChipStyle}>
          {call.abiLabel}
        </span>
      )}
      {call.outputs !== null && call.outputs.length > 0 && (
        <span data-testid="trace-return-values" className={traceReturnValuesStyle}>
          {' → returns '}
          {call.outputs.map((output, index) => (
            <span key={`${output.path}#${index}`}>
              {index > 0 && ', '}
              <span className={traceArgPathStyle}>{`${output.path}: `}</span>
              <DecodedArgValue value={output.value} />
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

type TraceMode = 'decoded' | 'raw';

function TraceNodeRow({
  node,
  decoded,
  mode,
  chainId,
  symbol,
  txGasUsed,
}: {
  node: CallTraceNode;
  decoded: DecodedTraceNode;
  mode: TraceMode;
  chainId: number;
  symbol: string;
  txGasUsed: bigint | null;
}) {
  const showSelector = node.selector !== null && !TRACE_CREATE_TYPES.has(node.type);
  const showDecoded = mode === 'decoded';
  const decodedRevert = showDecoded && decoded.revert !== null ? decoded.revert : null;
  const gasShare =
    node.gasUsed !== null && txGasUsed !== null ? gasShareLabel(node.gasUsed, txGasUsed) : '';
  const nativeDecimals = getNativeDecimals(chainId);

  return (
    <div className={traceNodeStyle}>
      <div className={traceRowStyle}>
        <CallTypeBadge type={node.type} />
        {node.depth === 0 && node.from !== null && (
          <CopyableHash
            value={node.from}
            truncated={truncatedAddress(node.from)}
            href={`/chain/${chainId}/address/${node.from}`}
          />
        )}
        <span className={traceMutedStyle} aria-hidden="true">
          →
        </span>
        {node.to !== null ? (
          <CopyableHash
            value={node.to}
            truncated={truncatedAddress(node.to)}
            href={`/chain/${chainId}/address/${node.to}`}
          />
        ) : (
          <span className={traceMutedStyle}>target not reported</span>
        )}
        {node.value !== null && node.value > 0n && (
          <span className={traceMutedStyle} title={`${node.value.toString()} wei`}>
            {formatValue(node.value, symbol, nativeDecimals)}
          </span>
        )}
        {node.gasUsed !== null && (
          <span className={traceMutedStyle}>
            {`gas ${formatNumber(node.gasUsed)}${gasShare !== '' ? ` · ${gasShare}` : ''}`}
          </span>
        )}
        {showSelector && <span>{node.selector}</span>}
      </div>
      {showDecoded &&
        decoded.calls.map((call, index) => (
          <DecodedCallLine
            key={`${call.abiKind}#${index}`}
            call={call}
            ambiguous={decoded.calls.length > 1}
          />
        ))}
      {(node.error !== null || node.revertReason !== null) && (
        <div className={traceErrorStyle}>
          {node.error !== null && <div>{`error: ${node.error}`}</div>}
          {decodedRevert === null && node.revertReason !== null && (
            <div>{`revert: ${node.revertReason}`}</div>
          )}
        </div>
      )}
      {decodedRevert !== null && (
        <div data-testid="trace-decoded-revert" className={traceErrorStyle}>
          {`revert: ${decodedRevert.text}`}
        </div>
      )}
      {node.calls.length > 0 && (
        <div className={traceChildrenStyle}>
          {node.calls.map((child, index) => (
            <TraceNodeRow
              key={index}
              node={child}
              decoded={decoded.children[index]}
              mode={mode}
              chainId={chainId}
              symbol={symbol}
              txGasUsed={txGasUsed}
            />
          ))}
        </div>
      )}
    </div>
  );
}

type TraceState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'loaded'; root: CallTraceNode }
  | { phase: 'empty' }
  | { phase: 'unsupported' }
  | { phase: 'error' };

type CallTraceCardProps = {
  chainId: number;
  txHash: string;
  txGasUsed?: string | null;
};

export function CallTraceCard({ chainId, txHash, txGasUsed }: CallTraceCardProps) {
  const [state, setState] = useState<TraceState>({ phase: 'idle' });
  const [mode, setMode] = useState<TraceMode>('decoded');
  const [abiMap, setAbiMap] = useState<ReadonlyMap<string, readonly TraceAbiCandidate[]>>(
    () => new Map(),
  );
  const [abiTimedOut, setAbiTimedOut] = useState<readonly string[] | null>(null);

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
      setMode('decoded');
      setAbiMap(new Map());
      setAbiTimedOut(null);
    },
  });

  const resolveFrameAbis = useCallback(
    (root: CallTraceNode) => {
      const targets = collectTraceAbiTargets(root);
      if (targets.length === 0) return;
      const abiSeq = claim();
      setAbiMap(new Map());
      setAbiTimedOut(null);
      void resolveTraceAbis(chainId, targets, {
        onResolved: (address, candidates) => {
          if (!isCurrent(abiSeq)) return;
          setAbiMap(previous => {
            const next = new Map(previous);
            next.set(address, candidates);
            return next;
          });
        },
      }).then(({ timedOut }) => {
        if (isCurrent(abiSeq)) setAbiTimedOut(timedOut);
      });
    },
    [chainId, claim, isCurrent],
  );

  const runFetch = useCallback(async () => {
    const seq = claim();
    setState({ phase: 'loading' });
    try {
      const root = await fetchCallTraceTree(chainId, txHash);
      if (!isCurrent(seq)) return;
      setState(root === null ? { phase: 'empty' } : { phase: 'loaded', root });
      if (root !== null) resolveFrameAbis(root);
    } catch (err) {
      if (!isCurrent(seq)) return;
      setState(isTraceUnsupportedError(err) ? { phase: 'unsupported' } : { phase: 'error' });
    }
  }, [chainId, txHash, claim, isCurrent, resolveFrameAbis]);

  const targets = useMemo(
    () => (state.phase === 'loaded' ? collectTraceAbiTargets(state.root) : []),
    [state],
  );
  const decoded = useMemo(
    () =>
      state.phase === 'loaded' ? decodeTrace(state.root, address => abiMap.get(address)) : null,
    [state, abiMap],
  );

  const headerMeta =
    state.phase === 'loaded'
      ? `${countNodes(state.root)} calls · depth ${maxDepth(state.root)}${
        countFailedCalls(state.root) > 0 ? ` · ${countFailedCalls(state.root)} failed` : ''
      }`
      : null;

  let txGasUsedBigint: bigint | null = null;
  if (txGasUsed !== undefined && txGasUsed !== null && txGasUsed !== '') {
    try {
      txGasUsedBigint = BigInt(txGasUsed);
    } catch {
      txGasUsedBigint = null;
    }
  }

  return (
    <Card>
      <CardHeader>
        <LazyCollapsibleHeader
          expanded={expanded}
          onToggle={handleToggle}
          onKeyDown={handleKeyDown}
          testId="call-trace-header"
        >
          <div className={lazyHeaderTitleRowStyle}>
            <CardTitle>Call Trace</CardTitle>
            {headerMeta !== null && <span className={lazyHeaderMetaStyle}>{headerMeta}</span>}
          </div>
        </LazyCollapsibleHeader>
      </CardHeader>
      {expanded && (
        <CardContent>
          {state.phase === 'loading' && <p className={statusTextStyle}>Fetching call trace…</p>}
          {state.phase === 'unsupported' && (
            <p className={statusTextStyle} data-testid="call-trace-unsupported">
              Call trace not supported by this RPC — the endpoint does not implement
              debug_traceTransaction. Everything else on this page is unaffected.
            </p>
          )}
          {state.phase === 'empty' && (
            <p className={statusTextStyle} data-testid="call-trace-empty">
              No calls recorded.
            </p>
          )}
          {state.phase === 'error' && (
            <ErrorState
              message="Failed to fetch the call trace from this RPC."
              onRetry={() => void runFetch()}
            />
          )}
          {state.phase === 'loaded' && decoded !== null && (
            <>
              <div className={traceToolbarStyle}>
                <button
                  type="button"
                  className={traceModeButtonStyle}
                  aria-pressed={mode === 'decoded'}
                  data-testid="call-trace-mode-decoded"
                  onClick={() => setMode('decoded')}
                >
                  Decoded
                </button>
                <button
                  type="button"
                  className={traceModeButtonStyle}
                  aria-pressed={mode === 'raw'}
                  data-testid="call-trace-mode-raw"
                  onClick={() => setMode('raw')}
                >
                  Raw
                </button>
              </div>
              {mode === 'decoded' && targets.length > 0 && abiTimedOut === null && (
                <p className={statusTextStyle} data-testid="call-trace-abi-pending">
                  Resolving contract ABIs…
                </p>
              )}
              {mode === 'decoded' && abiTimedOut !== null && abiTimedOut.length > 0 && (
                <p className={statusTextStyle} data-testid="call-trace-abi-timeout">
                  {`ABI lookup stopped after ${TRACE_ABI_BUDGET_MS / 1000}s — ${abiTimedOut.length} address(es) show selectors only.`}
                </p>
              )}
              <div className={traceTreeStyle}>
                <TraceNodeRow
                  node={state.root}
                  decoded={decoded}
                  mode={mode}
                  chainId={chainId}
                  symbol={getChainSymbol(chainId)}
                  txGasUsed={txGasUsedBigint}
                />
              </div>
            </>
          )}
        </CardContent>
      )}
    </Card>
  );
}
