import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { css } from '@linaria/core';
import { TypedLink, useSearch, useSetSearch } from '@native-router/react';
import { Alert } from 'haze-ui';
import { getChainSymbol, getNativeDecimals } from '@/config/chains';
import { cellText, formatHash, formatNumber, formatValue } from '@/util/format';
import {
  aggregateInternalTxns,
  flattenInternalTxTree,
  internalTxSummary,
  runTracePool,
  tracedScopeLabel,
  selectTraceScope,
  TRACE_CONCURRENCY,
  DEFAULT_INTERNAL_TX_DEPTH,
  MAX_INTERNAL_TX_DEPTH,
  type InternalTxAggregate,
  type TraceTxOutcome,
} from '@/util/internalTxScan';
import { addressSearchSchema, effectiveInternalTxDepth } from '@/views/Address/search';
import { fetchInternalTransactions, type InternalTxnsResult } from '@/services/addressScan';
import { CallTypeBadge } from '@/components/CallTypeBadge';
import { Badge } from '@/components/ui/Badge';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { DataTable, linkStyle, monoStyle } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingState } from '@/components/ui/LoadingState';
import { TracedProgress } from '@/components/TracedProgress';
import {
  depthCell,
  FailedTracesCollapsible,
  muted,
  summaryLine,
  traceOneTxOutcome,
  TRUNCATED_LIST_NOTE,
  TraceUnsupportedNotice,
} from '@/components/internalTxnsShared';

const DEPTH_PRESETS = [DEFAULT_INTERNAL_TX_DEPTH, 50, 100, MAX_INTERNAL_TX_DEPTH];

const tabHeader = css`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--haze-space-2) var(--haze-space-3);
  margin: 0 0 var(--haze-space-3);
`;

const scopeNote = css`
  margin: 0;
  flex: 1 1 32rem;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const depthControl = css`
  margin: 0;
  display: inline-flex;
  align-items: baseline;
  gap: var(--haze-space-2);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

const depthSelect = css`
  padding: var(--haze-space-1) var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  font-size: var(--haze-text-xs);
`;

const recordsCard = css`
  margin: 0 0 var(--haze-space-3);
`;

const recordsTitle = css`
  margin: 0 0 var(--haze-space-1);
  font-size: var(--haze-text-sm);
  font-weight: 600;
`;

const recordsScope = css`
  margin: 0 0 var(--haze-space-2);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const recordsDisclosure = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const recordsErrorLine = css`
  margin: 0 0 var(--haze-space-2);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const traceOneTx = (
  chainId: number,
  viewedAddress: string,
  hash: string,
): Promise<TraceTxOutcome> =>
  traceOneTxOutcome(chainId, hash, root => flattenInternalTxTree(hash, root, viewedAddress));

type InternalTxnsProps = {
  chainId: number;
  address: string;
  transactions: ReadonlyArray<{ hash: string }>;
  txLoading: boolean;
  txError: string | undefined;
  onTxRetry?: () => void;
  txPage: number;
  refreshSignal?: number;
  onRefreshed?: () => void;
};

export default function InternalTxns({
  chainId,
  address,
  transactions,
  txLoading,
  txError,
  txPage,
  refreshSignal = 0,
  onRefreshed,
  onTxRetry,
}: InternalTxnsProps) {
  const setSearch = useSetSearch(addressSearchSchema);
  const { itDepth: itDepthParam } = useSearch(addressSearchSchema);
  const traceDepth = effectiveInternalTxDepth(itDepthParam);
  const setTraceDepth = (next: number) => {
    void setSearch(prev => ({
      ...prev,
      tab: 'internal',
      itDepth: String(next),
    }));
  };

  const { txs: tracedTxs, truncated: windowDeeperThanTrace } = useMemo(
    () => selectTraceScope(transactions, traceDepth),
    [transactions, traceDepth],
  );
  const traceKey = useMemo(() => tracedTxs.map(tx => tx.hash).join('|'), [tracedTxs]);

  const [progress, setProgress] = useState<{ settled: number; total: number } | null>(null);
  const [aggregate, setAggregate] = useState<InternalTxAggregate | null>(null);
  const runSeq = useRef(0);
  const lastRunKey = useRef<string | null>(null);

  const sourceReady = !txLoading && txError === undefined && tracedTxs.length > 0;

  const runScan = useCallback(async () => {
    const seq = runSeq.current + 1;
    runSeq.current = seq;
    const hashes = tracedTxs.map(tx => tx.hash);
    setProgress({ settled: 0, total: hashes.length });
    setAggregate(null);
    const outcomes = await runTracePool(
      hashes,
      TRACE_CONCURRENCY,
      hash => traceOneTx(chainId, address, hash),
      settled => {
        if (runSeq.current === seq) setProgress({ settled, total: hashes.length });
      },
    );
    if (runSeq.current !== seq) return;
    setProgress(null);
    setAggregate(aggregateInternalTxns(outcomes));
  }, [chainId, address, tracedTxs]);

  useEffect(() => {
    if (!sourceReady) return;
    const key = `${chainId}:${address}:${traceKey}#${refreshSignal}`;
    if (lastRunKey.current === key) return;
    lastRunKey.current = key;
    void runScan();
  }, [sourceReady, traceKey, refreshSignal, runScan, chainId, address]);

  const reportedSignal = useRef(0);
  useEffect(() => {
    if (refreshSignal === 0 || progress !== null || reportedSignal.current === refreshSignal)
      return;
    reportedSignal.current = refreshSignal;
    onRefreshed?.();
  }, [refreshSignal, progress, onRefreshed]);

  const retry = () => {
    if (!sourceReady) return;
    void runScan();
  };

  const [records, setRecords] = useState<InternalTxnsResult | null>(null);
  const [recordsFailed, setRecordsFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setRecords(null);
    setRecordsFailed(false);
    fetchInternalTransactions(chainId, address, { offset: 0, limit: 50 })
      .then(result => {
        if (!cancelled) setRecords(result);
      })
      .catch(() => {
        if (!cancelled) setRecordsFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [chainId, address]);

  const depthOptions = DEPTH_PRESETS.includes(traceDepth)
    ? DEPTH_PRESETS
    : [...DEPTH_PRESETS, traceDepth].sort((a, b) => a - b);

  return (
    <div data-testid="internal-txns">
      <div className={tabHeader}>
        <p className={scopeNote} data-testid="internal-txns-scope-note">
          Internal transfers are traced on demand with <code>debug_traceTransaction</code> over the
          first {formatNumber(traceDepth)} discovered transactions of the selected window
          {windowDeeperThanTrace
            ? ` (the window holds ${formatNumber(transactions.length)} — more than the depth covers)`
            : ''}{' '}
          — not full indexing, and discovery itself is heuristic.
        </p>
        <label className={depthControl}>
          Trace depth
          <select
            data-testid="internal-tx-depth"
            className={depthSelect}
            value={String(traceDepth)}
            onChange={e => setTraceDepth(Number(e.target.value))}
          >
            {depthOptions.map(option => (
              <option key={option} value={String(option)}>
                {formatNumber(option)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {recordsFailed && (
        <p className={recordsErrorLine}>Deep-scan records are unavailable right now</p>
      )}

      {records !== null && records.total > 0 && (
        <section className={recordsCard} data-testid="deep-scan-records">
          <h4 className={recordsTitle}>Deep scan records</h4>
          <p className={recordsScope}>
            recorded while deep-scanning blocks where this address changed — internal calls to this
            address inside unrelated transactions in non-scanned blocks are not included
          </p>
          <DataTable>
            <thead>
              <tr>
                <th>Tx</th>
                <th>Type</th>
                <th>From</th>
                <th>To</th>
                <th>Value</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {records.transactions.map(record => (
                <tr key={`${record.transactionHash}-${record.tracePath}`}>
                  <td>
                    <TypedLink
                      to={`/chain/${chainId}/tx/${record.transactionHash}`}
                      className={linkStyle}
                      title={record.transactionHash}
                    >
                      {formatHash(record.transactionHash)}
                    </TypedLink>
                  </td>
                  <td>
                    <CallTypeBadge type={record.callType.toUpperCase()} label={record.callType} />
                  </td>
                  <td>
                    <CopyableHash
                      value={record.from}
                      truncated={cellText(record.from)}
                      href={`/chain/${chainId}/address/${record.from}`}
                    />
                  </td>
                  <td>
                    <CopyableHash
                      value={record.to}
                      truncated={cellText(record.to)}
                      href={`/chain/${chainId}/address/${record.to}`}
                    />
                  </td>
                  <td className={monoStyle}>
                    {record.value === '0'
                      ? '—'
                      : formatValue(
                          BigInt(record.value),
                          getChainSymbol(chainId),
                          getNativeDecimals(chainId),
                        )}
                  </td>
                  <td>
                    {record.reverted ? (
                      <Badge variant="warning" size="sm">
                        reverted
                      </Badge>
                    ) : (
                      <span className={muted}>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
          {records.total > records.transactions.length && (
            <p className={recordsDisclosure}>
              Showing {formatNumber(records.transactions.length)} of{' '}
              {formatNumber(records.total)}
            </p>
          )}
        </section>
      )}

      {txLoading && <LoadingState message="Scanning recent chain history..." />}

      {!txLoading && txError !== undefined && (
        <ErrorState
          message={`The discovered transaction list failed (${txError}) — internal tracing follows that list.`}
          onRetry={onTxRetry}
        />
      )}

      {!txLoading && txError === undefined && tracedTxs.length === 0 && (
        <Alert variant="info">
          No discovered transactions in the current window — there is nothing to trace. Internal
          transfers live inside transactions, so an empty discovered set cannot say anything about
          them.
        </Alert>
      )}

      {sourceReady && progress !== null && aggregate === null && (
        <TracedProgress settled={progress.settled} total={progress.total} />
      )}

      {sourceReady && aggregate !== null && (
        <>
          {aggregate.unsupported ? (
            <TraceUnsupportedNotice testId="internal-txns-unsupported" onRetry={retry} />
          ) : (
            <>
              <p className={summaryLine} data-testid="internal-txns-summary">
                {internalTxSummary(aggregate)} · {tracedScopeLabel(tracedTxs.length, txPage)}
              </p>
              {aggregate.truncated && (
                <p className={summaryLine}>{TRUNCATED_LIST_NOTE}</p>
              )}
              {aggregate.rows.length === 0 ? (
                <Alert variant="info">
                  No internal transfers found in the traced transactions. Only transactions the
                  heuristic discovered were traced — this is not a claim that the address has none.
                </Alert>
              ) : (
                <DataTable>
                  <thead>
                    <tr>
                      <th>Parent Tx</th>
                      <th>Type</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Value</th>
                      <th>Depth</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aggregate.rows.map((row, index) => (
                      <tr key={`${row.txHash}-${index}`}>
                        <td>
                          <TypedLink
                            to={`/chain/${chainId}/tx/${row.txHash}`}
                            className={linkStyle}
                            title={row.txHash}
                          >
                            {formatHash(row.txHash)}
                          </TypedLink>
                        </td>
                        <td>
                          <CallTypeBadge type={row.type} />
                        </td>
                        <td>
                          {row.from !== null ? (
                            <CopyableHash
                              value={row.from}
                              truncated={cellText(row.from)}
                              href={`/chain/${chainId}/address/${row.from}`}
                            />
                          ) : (
                            <span className={muted}>not reported</span>
                          )}
                        </td>
                        <td>
                          {row.to !== null ? (
                            <CopyableHash
                              value={row.to}
                              truncated={cellText(row.to)}
                              href={`/chain/${chainId}/address/${row.to}`}
                            />
                          ) : (
                            <span className={muted}>not reported</span>
                          )}
                        </td>
                        <td className={monoStyle}>
                          {row.value !== null && row.value > 0n
                            ? formatValue(
                                row.value,
                                getChainSymbol(chainId),
                                getNativeDecimals(chainId),
                              )
                            : '—'}
                        </td>
                        <td className={depthCell}>{row.depth}</td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              )}
              {aggregate.failedTxs.length > 0 && (
                <FailedTracesCollapsible
                  failures={aggregate.failedTxs}
                  chainId={chainId}
                  onRetry={retry}
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
