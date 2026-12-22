import { Fragment, useMemo } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink, useSearch, useSetSearch } from '@native-router/react';
import { z } from 'zod';

import TopNavigation from '@/components/TopNavigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { RefreshButton } from '@/components/ui/RefreshButton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { DataTable, linkStyle, monoStyle } from '@/components/ui/DataTable';
import { EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { TableSkeleton } from '@/components/ui/LoadingState';
import { noticeBarStyle } from '@/components/ui/noticeBar';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { getChainInfo } from '@/config/chains';
import { usePendingTransactions, type PoolEntry } from '@/services/txpool';
import { formatGwei, weiToGwei } from '@/services/gasHistory';
import {
  analyzeMempool,
  type AnalyzedPoolEntry,
  type MempoolAnalysis,
  type MempoolRenderUnit,
} from '@/util/mempoolAnalysis';
import { cellText, formatHash, formatNativeDisplay, formatNumber } from '@/util/format';
import { ownResult } from '@/util/useQuery';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { PageCoverageBadge } from '@/views/PageCoverageBadge';
import { chainPageInfo, useChainPage } from '@/views/chainNav';

export const pendingSearchSchema = z.object({
  group: z.enum(['1']).optional().catch(undefined),
});

const countsRow = cx(
  noticeBarStyle,
  css`
    gap: var(--haze-space-3);
    flex-wrap: wrap;
  `,
);

const truncatedNote = css`
  color: var(--haze-color-text-secondary);
`;

const broadcastLinkNote = css`
  margin: calc(-1 * var(--haze-space-4)) 0 var(--haze-space-5);
  font-size: var(--haze-text-sm);
`;

const analysisStrip = cx(
  noticeBarStyle,
  css`
    flex-direction: column;
    align-items: stretch;
  `,
);

const analysisDerivation = css`
  color: var(--haze-color-text-secondary);
`;

const mempoolNote = css`
  margin-top: var(--haze-space-3);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
`;

const unsupportedLead = css`
  margin: 0 0 var(--haze-space-2) 0;
  font-weight: 600;
`;

const contractCreationNote = css`
  color: var(--haze-color-text-muted);
`;

const hashCell = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
`;

const groupHeaderRow = css`
  td {
    background: var(--haze-color-primary-subtle);
    font-weight: 600;
    font-size: var(--haze-text-sm);
  }
`;

export const formatPoolValue = (wei: bigint, decimals: number, symbol: string): string =>
  formatNativeDisplay(wei, decimals, { symbol });

const formatGweiWei = (wei: bigint): string => formatGwei(weiToGwei(wei));

export const gasPriceCellLabel = (entry: PoolEntry): string => {
  if (entry.maxFeePerGas !== undefined) return `≤ ${formatGweiWei(entry.maxFeePerGas)} gwei`;
  if (entry.gasPrice !== undefined) return `${formatGweiWei(entry.gasPrice)} gwei`;
  return '—';
};

export const analysisSummaryText = (analysis: MempoolAnalysis): string => {
  if (analysis.total === 0) return 'Pool snapshot empty';
  const accountWord = analysis.distinctAccounts === 1 ? 'account' : 'accounts';
  const conflictWord =
    analysis.conflictGroupCount === 1 ? 'replaceable conflict' : 'replaceable conflicts';
  const caps = analysis.capStats;
  const capsText =
    caps.count > 0 &&
    caps.min !== null &&
    caps.p25 !== null &&
    caps.median !== null &&
    caps.max !== null
      ? `fee caps min ${formatGweiWei(caps.min)} · p25 ${formatGweiWei(caps.p25)} · median ${formatGweiWei(caps.median)} · max ${formatGweiWei(caps.max)} gwei`
      : 'fee caps — no fee data reported';
  const tips = analysis.tipStats;
  const tipsText =
    tips.count > 0 && tips.p25 !== null && tips.median !== null
      ? `tips (1559 only) p25 ${formatGweiWei(tips.p25)} · median ${formatGweiWei(tips.median)} gwei`
      : 'tips (1559 only) — no EIP-1559 entries';
  return `${formatNumber(analysis.total)} pending · ${formatNumber(analysis.distinctAccounts)} ${accountWord} · ${formatNumber(analysis.conflictGroupCount)} ${conflictWord} · ${capsText} · ${tipsText}`;
};

export const conflictBadgeTitle = (entry: AnalyzedPoolEntry): string => {
  const conflict = entry.conflict;
  if (conflict === null) return '';
  return `${formatNumber(conflict.size)} transactions compete for this sender and nonce — ${formatHash(conflict.winnerHash)} currently the likely winner`;
};

export default function PendingTransactionsPage() {
  const { rawChainId, currentChainId, chainInfo, handleChainChange } = useChainPage('/pending');

  if (!chainInfo) {
    return (
      <UnsupportedChainPage
        chainId={currentChainId}
        onChainChange={handleChainChange}
        rawChainId={rawChainId}
      />
    );
  }

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <PageHeader
          title="Pending Transactions"
          chainInfo={chainPageInfo(currentChainId)}
        />

        <p className={broadcastLinkNote}>
          <TypedLink to={`/chain/${currentChainId}/broadcast`} className={linkStyle}>
            Broadcast a signed transaction →
          </TypedLink>
        </p>

        <PageCoverageBadge routePath="/chain/:chainId/pending" />

        <PendingBody chainId={currentChainId} />
      </PageContainer>
    </>
  );
}

function PendingBody({ chainId }: { chainId: number }) {
  const feed = usePendingTransactions(chainId);
  const setSearch = useSetSearch(pendingSearchSchema);
  const { group: groupParam } = useSearch(pendingSearchSchema);

  const own = ownResult(feed.data, { chainId });

  const pendingEntries = useMemo(() => (own?.status === 'ok' ? own.pending : []), [own]);
  const analysis = useMemo(() => analyzeMempool(pendingEntries), [pendingEntries]);

  const grouped = groupParam !== undefined;
  const toggleGrouped = () => {
    void setSearch(prev => {
      if (!grouped) return { ...prev, group: '1' };
      const { group: _removed, ...rest } = prev;
      return rest;
    });
  };

  const native = getChainInfo(chainId)?.nativeCurrency;
  const decimals = native?.decimals ?? 18;
  const symbol = native?.symbol ?? 'ETH';

  if (own === undefined && feed.loading) {
    return <TableSkeleton rows={10} cols={6} />;
  }

  if (own === undefined) {
    return (
      <div data-testid="pending-failed">
        <ErrorState
          message={
            feed.error instanceof Error
              ? feed.error.message
              : 'Failed to fetch the transaction pool'
          }
          onRetry={feed.refetch}
        />
      </div>
    );
  }

  if (own.status === 'unsupported') {
    return (
      <div data-testid="pending-unsupported">
        <Card>
          <CardHeader>
            <CardTitle>Transaction pool unavailable</CardTitle>
          </CardHeader>
          <CardContent>
            <p className={unsupportedLead}>{own.message}</p>
            <p className={mempoolNote}>
              Exposing the pool is a node operator decision — the endpoint this explorer uses keeps
              its txpool private. Nothing is wrong with the chain; the pending list simply cannot be
              served from here.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (own.status === 'failed') {
    return (
      <div data-testid="pending-failed">
        <ErrorState message={own.message} onRetry={feed.refetch} />
      </div>
    );
  }

  const note = (
    <p className={mempoolNote}>
      Pool entries carry no timestamps, so no age column is shown. This list is this node&rsquo;s
      own view of its mempool — other nodes may hold different entries, and being listed does not
      guarantee inclusion in a block.
    </p>
  );

  const units: MempoolRenderUnit[] = grouped
    ? analysis.renderPlan
    : analysis.entries.map(entry => ({ kind: 'solo', entry }));

  return (
    <>
      <div className={countsRow}>
        <span data-testid="pending-counts">
          {formatNumber(own.pendingCount)} pending · {formatNumber(own.queuedCount)} queued
        </span>
        {own.truncated && (
          <span className={truncatedNote} data-testid="pending-truncated">
            Showing first {formatNumber(own.pending.length)} of {formatNumber(own.pendingCount)}{' '}
            pending transactions
          </span>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={toggleGrouped}
          disabled={own.pending.length === 0}
        >
          {grouped ? 'Flat list' : 'Group conflicts'}
        </Button>
        <RefreshButton onClick={() => void feed.refetch()} fetching={feed.fetching} />
      </div>

      <div className={analysisStrip}>
        <span data-testid="pending-analysis">{analysisSummaryText(analysis)}</span>
        <span className={analysisDerivation} data-testid="pending-analysis-derivation">
          {own.truncated
            ? `Derived from this node’s current pool snapshot (first ${formatNumber(own.pending.length)} of ${formatNumber(own.pendingCount)} entries shown) — other nodes may hold a different view.`
            : 'Derived from this node’s current pool snapshot — other nodes may hold a different view.'}
        </span>
      </div>

      {own.pending.length === 0 ? (
        <EmptyState message="No pending transactions — this node’s pool is empty right now" />
      ) : (
        <DataTable>
          <thead>
            <tr>
              <th>Txn Hash</th>
              <th>From</th>
              <th>To</th>
              <th>Value</th>
              <th>Gas Price</th>
              <th>Nonce</th>
            </tr>
          </thead>
          <tbody>
            {units.map(unit =>
              unit.kind === 'group' ? (
                <Fragment key={`conflict:${unit.group.winnerHash}`}>
                  <tr className={groupHeaderRow} data-testid="pending-conflict-group">
                    <td colSpan={6}>
                      {cellText(unit.group.from)} · nonce {formatNumber(unit.group.nonce)} ·{' '}
                      {formatNumber(unit.group.size)} competing transactions — likely winner first
                    </td>
                  </tr>
                  {unit.group.members.map(member => (
                    <PendingRow
                      key={member.hash}
                      entry={member}
                      chainId={chainId}
                      decimals={decimals}
                      symbol={symbol}
                    />
                  ))}
                </Fragment>
              ) : (
                <PendingRow
                  key={unit.entry.hash}
                  entry={unit.entry}
                  chainId={chainId}
                  decimals={decimals}
                  symbol={symbol}
                />
              ),
            )}
          </tbody>
        </DataTable>
      )}

      {note}
    </>
  );
}

function PendingRow({
  entry,
  chainId,
  decimals,
  symbol,
}: {
  entry: AnalyzedPoolEntry;
  chainId: number;
  decimals: number;
  symbol: string;
}) {
  return (
    <tr>
      <td>
        <span className={hashCell}>
          <CopyableHash
            value={entry.hash}
            truncated={formatHash(entry.hash)}
            href={`/chain/${chainId}/tx/${entry.hash}`}
          />
          {entry.conflict !== null && (
            <span title={conflictBadgeTitle(entry)} data-testid="pending-replaceable">
              <Badge variant="warning" size="sm">
                Replaceable
              </Badge>
            </span>
          )}
        </span>
      </td>
      <td>
        <CopyableHash
          value={entry.from}
          truncated={cellText(entry.from)}
          href={`/chain/${chainId}/address/${entry.from}`}
        />
      </td>
      <td>
        {entry.to === null ? (
          <span className={contractCreationNote}>Contract creation</span>
        ) : (
          <CopyableHash
            value={entry.to}
            truncated={cellText(entry.to)}
            href={`/chain/${chainId}/address/${entry.to}`}
          />
        )}
      </td>
      <td className={monoStyle}>{formatPoolValue(entry.value, decimals, symbol)}</td>
      <td className={monoStyle}>{gasPriceCellLabel(entry)}</td>
      <td className={monoStyle}>{entry.nonce}</td>
    </tr>
  );
}
