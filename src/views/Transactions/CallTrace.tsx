import { css } from '@linaria/core';
import { useCallback, useState } from 'react';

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
import { fetchCallTraceTree } from '@/util/callTraceRpc';
import { formatNumber, formatPercentage, formatValue } from '@/util/format';
import { useLazyExpand } from '@/util/useLazyExpand';
import {
  countFailedCalls,
  countNodes,
  isTraceUnsupportedError,
  maxDepth,
  type CallTraceNode,
} from '@/util/traceFormat';
import { truncatedAddress } from '@/views/Transactions/methodColumn';

const CREATE_FAMILY = new Set(['CREATE', 'CREATE2', 'SELFDESTRUCT']);

const statusTextStyle = css`
  margin: 0;
  color: var(--haze-color-text-muted);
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

const gasShareLabel = (nodeGasUsed: bigint, txGasUsed: bigint): string => {
  if (txGasUsed === 0n) return '';
  const percent = (Number(nodeGasUsed) / Number(txGasUsed)) * 100;
  return formatPercentage(percent, 1);
};

function TraceNodeRow({
  node,
  chainId,
  symbol,
  txGasUsed,
}: {
  node: CallTraceNode;
  chainId: number;
  symbol: string;
  txGasUsed: bigint | null;
}) {
  const showSelector = node.selector !== null && !CREATE_FAMILY.has(node.type);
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
      {(node.error !== null || node.revertReason !== null) && (
        <div className={traceErrorStyle}>
          {node.error !== null && <div>{`error: ${node.error}`}</div>}
          {node.revertReason !== null && <div>{`revert: ${node.revertReason}`}</div>}
        </div>
      )}
      {node.calls.length > 0 && (
        <div className={traceChildrenStyle}>
          {node.calls.map((child, index) => (
            <TraceNodeRow
              key={index}
              node={child}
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
    },
  });

  const runFetch = useCallback(async () => {
    const seq = claim();
    setState({ phase: 'loading' });
    try {
      const root = await fetchCallTraceTree(chainId, txHash);
      if (!isCurrent(seq)) return;
      setState(root === null ? { phase: 'empty' } : { phase: 'loaded', root });
    } catch (err) {
      if (!isCurrent(seq)) return;
      setState(isTraceUnsupportedError(err) ? { phase: 'unsupported' } : { phase: 'error' });
    }
  }, [chainId, txHash, claim, isCurrent]);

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
          {state.phase === 'loaded' && (
            <div className={traceTreeStyle}>
              <TraceNodeRow
                node={state.root}
                chainId={chainId}
                symbol={getChainSymbol(chainId)}
                txGasUsed={txGasUsedBigint}
              />
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
