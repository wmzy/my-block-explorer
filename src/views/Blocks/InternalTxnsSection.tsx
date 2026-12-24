import { useCallback, useState } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { Alert } from 'haze-ui';

import { Badge } from '@/components/ui/Badge';
import { CallTypeBadge } from '@/components/CallTypeBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { DataTable, linkStyle, monoStyle } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import {
  LazyCollapsibleHeader,
  lazyHeaderMetaStyle,
  lazyHeaderTitleRowStyle,
} from '@/components/ui/LazyCollapsibleHeader';
import { LoadingState } from '@/components/ui/LoadingState';
import { TracedProgress } from '@/components/TracedProgress';
import {
  depthCell,
  FailedTracesCollapsible,
  muted,
  summaryLine,
  traceOneTxOutcome,
  TraceUnsupportedNotice,
  TruncatedListNote,
} from '@/components/internalTxnsShared';
import { getChainSymbol, getNativeDecimals } from '@/config/chains';
import { useLazyExpand } from '@/util/useLazyExpand';
import { rpcRequest } from '@/util/callTraceRpc';
import { cellText, formatHash, formatNumber, formatValue } from '@/util/format';
import { runTracePool, TRACE_CONCURRENCY } from '@/util/internalTxScan';
import { t, tPlural, useLocale } from '@/i18n';
import {
  blockInternalTxnsSummary,
  blockTraceTruncationLabel,
  extractBlockTxHashes,
  flattenBlockInternalFrames,
  groupBlockInternalTxns,
  rowCarriesValue,
  selectBlockTraceScope,
  type BlockInternalTxnsAggregate,
  type BlockTraceTxOutcome,
} from './internalTxns';

const scopeNote = css`
  margin: 0 0 var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const valueCell = cx(
  monoStyle,
  css`
    white-space: nowrap;
  `,
);

const rowErrorStyle = cx(
  monoStyle,
  css`
    display: block;
    margin-top: var(--haze-space-1);
    color: var(--haze-color-danger);
    word-break: break-all;
  `,
);

const txGroup = css`
  margin: 0 0 var(--haze-space-4);
`;

const txGroupHeader = css`
  display: flex;
  align-items: baseline;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
  margin: 0 0 var(--haze-space-2);
  font-size: var(--haze-text-sm);
  font-weight: 600;
`;

const txGroupMeta = css`
  font-weight: 400;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const fetchBlockTxHashes = async (chainId: number, blockHash: string): Promise<string[]> => {
  const block = await rpcRequest(chainId, {
    method: 'eth_getBlockByHash',
    params: [blockHash, true],
  });
  const hashes = extractBlockTxHashes(block);
  if (hashes === null) {
    throw new Error('the block payload did not carry a usable transaction list');
  }
  return hashes;
};

const traceOneTx = (chainId: number, hash: string): Promise<BlockTraceTxOutcome> =>
  traceOneTxOutcome(chainId, hash, root => flattenBlockInternalFrames(hash, root));

type SweepResult = {
  aggregate: BlockInternalTxnsAggregate;
  scopedCount: number;
  totalCount: number;
};

type SweepState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'tracing'; settled: number; total: number }
  | { phase: 'settled'; result: SweepResult }
  | { phase: 'unsupported' }
  | { phase: 'error' };

type InternalTxnsSectionProps = {
  chainId: number;
  blockHash: string;
  transactionCount: number;
};

function InternalTxnsSection({
  chainId,
  blockHash,
  transactionCount,
}: InternalTxnsSectionProps) {
  useLocale();
  const [state, setState] = useState<SweepState>({ phase: 'idle' });

  const {
    expanded,
    toggle: handleToggle,
    handleKeyDown,
    claim,
    isCurrent,
  } = useLazyExpand(`${chainId}:${blockHash}`, {
    onFirstExpand: () => {
      if (transactionCount <= 0) return false;
      void runSweep();
      return true;
    },
    onReset: () => {
      setState({ phase: 'idle' });
    },
  });

  const runSweep = useCallback(async () => {
    const seq = claim();
    setState({ phase: 'loading' });
    try {
      const allHashes = await fetchBlockTxHashes(chainId, blockHash);
      if (!isCurrent(seq)) return;
      const hashes = selectBlockTraceScope(allHashes.map(hash => ({ hash }))).txs.map(
        tx => tx.hash,
      );
      if (hashes.length === 0) {
        setState({
          phase: 'settled',
          result: {
            aggregate: groupBlockInternalTxns([]),
            scopedCount: 0,
            totalCount: allHashes.length,
          },
        });
        return;
      }
      setState({ phase: 'tracing', settled: 0, total: hashes.length });
      const outcomes = await runTracePool(
        hashes,
        TRACE_CONCURRENCY,
        hash => traceOneTx(chainId, hash),
        settled => {
          if (isCurrent(seq)) {
            setState({ phase: 'tracing', settled, total: hashes.length });
          }
        },
      );
      if (!isCurrent(seq)) return;
      const aggregate = groupBlockInternalTxns(outcomes);
      if (aggregate.unsupported) {
        setState({ phase: 'unsupported' });
        return;
      }
      setState({
        phase: 'settled',
        result: { aggregate, scopedCount: hashes.length, totalCount: allHashes.length },
      });
    } catch {
      if (!isCurrent(seq)) return;
      setState({ phase: 'error' });
    }
  }, [chainId, blockHash, claim, isCurrent]);

  const retry = () => {
    if (transactionCount === 0) return;
    void runSweep();
  };

  const symbol = getChainSymbol(chainId);
  const nativeDecimals = getNativeDecimals(chainId);
  const headerMeta =
    state.phase === 'settled' ? blockInternalTxnsSummary(state.result.aggregate) : null;

  const renderSettled = (result: SweepResult) => {
    const { aggregate, scopedCount, totalCount } = result;
    const capLabel = blockTraceTruncationLabel(scopedCount, totalCount);
    return (
      <>
        <p className={summaryLine} data-testid="block-internal-txns-summary">
          {blockInternalTxnsSummary(aggregate)}
        </p>
        {capLabel !== null && (
          <p className={summaryLine} data-testid="block-internal-txns-cap">
            {t('blocks.internalTxns.capNote', { label: capLabel })}
          </p>
        )}
        {aggregate.truncated && <TruncatedListNote testId="block-internal-txns-row-cap" />}
        {aggregate.groups.length === 0 ? (
          <div data-testid="block-internal-txns-empty">
            <Alert variant="info">{t('blocks.internalTxns.emptyAlert')}</Alert>
          </div>
        ) : (
          aggregate.groups.map(group => (
            <section key={group.hash} className={txGroup} data-testid="block-internal-txns-group">
              <h4 className={txGroupHeader}>
                <TypedLink
                  to={`/chain/${chainId}/tx/${group.hash}`}
                  className={linkStyle}
                  title={group.hash}
                >
                  {formatHash(group.hash)}
                </TypedLink>
                <span className={txGroupMeta}>
                  {t('blocks.internalTxns.counted', {
                    count: formatNumber(group.rows.length),
                    unit: tPlural('blocks.internalTxns.unit.call', group.rows.length),
                  })}
                </span>
                {group.truncated && (
                  <Badge variant="warning" size="sm">
                    {t('blocks.internalTxns.badge.truncated')}
                  </Badge>
                )}
              </h4>
              <DataTable>
                <thead>
                  <tr>
                    <th>{t('blocks.internalTxns.col.type')}</th>
                    <th>{t('blocks.internalTxns.col.from')}</th>
                    <th>{t('blocks.internalTxns.col.to')}</th>
                    <th>{t('blocks.internalTxns.col.value')}</th>
                    <th>{t('blocks.internalTxns.col.selector')}</th>
                    <th>{t('blocks.internalTxns.col.depth')}</th>
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((row, index) => (
                    <tr key={`${row.txHash}-${index}`}>
                      <td>
                        <CallTypeBadge type={row.type} />
                        {(row.error !== null || row.revertReason !== null) && (
                          <span className={rowErrorStyle}>
                            {row.error !== null && (
                              <div>
                                {t('blocks.internalTxns.rowError', { message: row.error })}
                              </div>
                            )}
                            {row.revertReason !== null && (
                              <div>
                                {t('blocks.internalTxns.rowRevert', { reason: row.revertReason })}
                              </div>
                            )}
                          </span>
                        )}
                      </td>
                      <td>
                        {row.from !== null ? (
                          <CopyableHash
                            value={row.from}
                            truncated={cellText(row.from, '')}
                            href={`/chain/${chainId}/address/${row.from}`}
                          />
                        ) : (
                          <span className={muted}>{t('blocks.internalTxns.notReported')}</span>
                        )}
                      </td>
                      <td>
                        {row.to !== null ? (
                          <CopyableHash
                            value={row.to}
                            truncated={cellText(row.to, '')}
                            href={`/chain/${chainId}/address/${row.to}`}
                          />
                        ) : (
                          <span className={muted}>{t('blocks.internalTxns.notReported')}</span>
                        )}
                      </td>
                      <td className={valueCell}>
                        {rowCarriesValue(row.value)
                          ? formatValue(row.value, symbol, nativeDecimals)
                          : '—'}
                      </td>
                      <td className={monoStyle}>{row.selector ?? '—'}</td>
                      <td className={depthCell}>{row.depth}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </section>
          ))
        )}
        {aggregate.failedTxs.length > 0 && (
          <FailedTracesCollapsible
            failures={aggregate.failedTxs}
            chainId={chainId}
            onRetry={retry}
          />
        )}
      </>
    );
  };

  return (
    <Card>
      <CardHeader>
        <LazyCollapsibleHeader
          expanded={expanded}
          onToggle={handleToggle}
          onKeyDown={handleKeyDown}
          testId="block-internal-txns-header"
        >
          <div className={lazyHeaderTitleRowStyle}>
            <CardTitle>{t('blocks.internalTxns.title')}</CardTitle>
            {headerMeta !== null && <span className={lazyHeaderMetaStyle}>{headerMeta}</span>}
          </div>
        </LazyCollapsibleHeader>
      </CardHeader>
      {expanded && (
        <CardContent>
          <p className={scopeNote} data-testid="block-internal-txns-scope">
            {t('blocks.internalTxns.scopeNote')}
          </p>
          {transactionCount === 0 && (
            <div data-testid="block-internal-txns-zero">
              <Alert variant="info">{t('blocks.internalTxns.zeroTxs')}</Alert>
            </div>
          )}
          {transactionCount > 0 && state.phase === 'loading' && (
            <LoadingState message={t('blocks.internalTxns.fetchingList')} />
          )}
          {transactionCount > 0 && state.phase === 'tracing' && (
            <TracedProgress settled={state.settled} total={state.total} />
          )}
          {transactionCount > 0 && state.phase === 'error' && (
            <ErrorState
              message={t('blocks.internalTxns.fetchListFailed')}
              onRetry={retry}
            />
          )}
          {transactionCount > 0 && state.phase === 'unsupported' && (
            <TraceUnsupportedNotice testId="block-internal-txns-unsupported" onRetry={retry} />
          )}
          {transactionCount > 0 && state.phase === 'settled' && renderSettled(state.result)}
        </CardContent>
      )}
    </Card>
  );
}

export default InternalTxnsSection;
