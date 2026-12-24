import { css, cx } from '@linaria/core';
import { useCallback, useMemo, type ReactNode } from 'react';
import { TypedLink } from '@native-router/react';
import { getAddress } from 'viem';
import { Collapsible } from '@/components/ui/Collapsible';
import { Button } from '@/components/ui/Button';
import { linkStyle } from '@/components/ui/DataTable';
import { shimmerSweep } from '@/components/ui/skeleton';
import { ApiError } from '@/util/apiError';
import { get, longRunningApi, withSignal } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook, ownResult } from '@/util/useQuery';
import { cellText, formatDateTime, formatHash, formatNumber, formatRawUnits } from '@/util/format';
import { useTokenMetadata, type TokenMetadata } from '@/services/tokenMetadata';
import { encodeRevokeIntent } from '@/views/Contract/revokeIntent';
import { t, useLocale } from '@/i18n';

export type ApprovalKind = 'erc20' | 'erc721' | 'erc1155';

export type DiscoveredApproval = {
  token: string;
  spender: string;
  kind?: ApprovalKind;
  tokenId?: string;
  allowance: string;
  isMax: boolean;
};

export type ApprovalHistoryEvent = {
  kind: ApprovalKind;
  approvalEvent: 'Approval' | 'ApprovalForAll';
  token: string;
  owner: string;
  spender: string;
  blockNumber: number;
  txHash: string;
  value: string | null;
};

export type ApprovalsPage = {
  chainId: number;
  address: string;
  approvals: DiscoveredApproval[];
  history?: ApprovalHistoryEvent[];
  historyTruncated?: boolean;
  scannedAt?: string;
  windowBlocks: number;
  coverage: 'complete' | 'partial' | 'scan-failed';
  pairCount: number;
  truncated: boolean;
  reason?: 'allowance-read-failed';
};

function fetchAddressApprovals(
  chainId: number,
  address: string,
  window?: number,
  signal?: AbortSignal,
): Promise<ApprovalsPage | undefined> {
  if (chainId <= 0 || address === '') return Promise.resolve(undefined);
  return get<ApprovalsPage>(
    `/api/chains/${chainId}/addresses/${address}/approvals`,
    { window },
    withSignal(longRunningApi, signal),
  );
}

const approvalsCache = createQueryCache<
  ApprovalsPage | undefined,
  [number, string, number | undefined]
>('address-approvals');

const queryApprovals = bindQueryFn(fetchAddressApprovals, approvalsCache);

const useApprovalsQuery = createQueryHook({ queryFn: queryApprovals });

type ApprovalSectionProps = {
  chainId: number;
  address: string;
};

const approvalsToolbar = css`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  margin-bottom: var(--haze-space-3);
`;

const approvalsScannedAt = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-font-size-sm);
`;

const externalLink = css`
  color: var(--haze-color-primary);
  text-decoration: none;
  &:hover {
    text-decoration: underline;
  }
`;

const approvalsTableWrap = css`
  overflow-x: auto;
`;

const approvalsTable = css`
  width: 100%;
  border-collapse: collapse;
  font-size: var(--haze-font-size-sm);

  th {
    text-align: left;
    color: var(--haze-color-text-muted);
    font-weight: var(--haze-font-weight-medium, 500);
    padding: var(--haze-space-2) var(--haze-space-3) var(--haze-space-2) 0;
    border-bottom: 1px solid var(--haze-color-border);
    white-space: nowrap;
  }

  td {
    padding: var(--haze-space-2) var(--haze-space-3) var(--haze-space-2) 0;
    border-bottom: 1px solid var(--haze-color-border);
    vertical-align: top;
    word-break: break-word;
  }
`;

const allowanceCell = css`
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
`;

const maxBadge = css`
  display: inline-block;
  padding: 0 var(--haze-space-2);
  border-radius: var(--haze-radius-full, 999px);
  background: var(--haze-color-warning-subtle, var(--haze-color-warning));
  color: var(--haze-color-warning);
  font-size: var(--haze-font-size-xs, 0.75rem);
  font-weight: 600;
  line-height: 1.6;
`;

const kindBadge = css`
  display: inline-block;
  padding: 0 var(--haze-space-2);
  border-radius: var(--haze-radius-full, 999px);
  background: var(--haze-color-bg-muted, var(--haze-color-bg-subtle));
  color: var(--haze-color-text-muted);
  font-size: var(--haze-font-size-xs, 0.75rem);
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
`;

const revokeLink = css`
  color: var(--haze-color-primary);
  text-decoration: none;
  white-space: nowrap;
  &:hover {
    text-decoration: underline;
  }
`;

const approvalsCaveats = css`
  list-style: none;
  margin: var(--haze-space-3) 0 0;
  padding: 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-font-size-sm);
  display: grid;
  gap: var(--haze-space-1);
`;

const approvalsNote = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-font-size-sm);
`;

const approvalsUnavailable = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-font-size-sm);
  padding: var(--haze-space-2) 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
`;

const approvalsSkeleton = cx(
  shimmerSweep,
  css`
    display: inline-block;
    width: 100%;
    height: 3rem;
    border-radius: var(--haze-radius-md, var(--haze-radius-lg));
  `,
);

const historySection = css`
  margin-top: var(--haze-space-4);
`;

const kindLabel = (kind: ApprovalKind): string => {
  if (kind === 'erc721') return t('addressActivity.approvals.kind.erc721');
  if (kind === 'erc1155') return t('addressActivity.approvals.kind.erc1155');
  return t('addressActivity.approvals.kind.erc20');
};

const revokeHref = (approval: DiscoveredApproval): string | null => {
  const kind = approval.kind ?? 'erc20';
  if (kind === 'erc20' && approval.allowance === '0') return null;
  if (kind === 'erc721' && approval.tokenId === undefined) return null;
  return encodeRevokeIntent({
    kind,
    token: approval.token,
    spender: approval.spender,
    ...(kind === 'erc721' ? { tokenId: approval.tokenId } : {}),
  });
};

function ApprovalRow({
  approval,
  symbol,
  decimals,
  chainId,
}: {
  approval: DiscoveredApproval;
  symbol: string | null;
  decimals: number | null;
  chainId: number;
}) {
  const kind = approval.kind ?? 'erc20';

  let allowanceBody: ReactNode;
  if (kind === 'erc721') {
    allowanceBody = (
      <span title={t('addressActivity.approvals.allowance.erc721Title')}>
        {t('addressActivity.approvals.allowance.erc721')}
      </span>
    );
  } else if (kind === 'erc1155') {
    allowanceBody = (
      <span title={t('addressActivity.approvals.allowance.erc1155Title')}>
        {t('addressActivity.approvals.allowance.erc1155')}
      </span>
    );
  } else if (approval.isMax) {
    allowanceBody = (
      <span className={maxBadge} data-testid="approval-max-badge" title={approval.allowance}>
        {t('addressActivity.approvals.allowance.max')}
      </span>
    );
  } else if (decimals !== null) {
    allowanceBody = (
      <span title={approval.allowance}>{formatRawUnits(approval.allowance, decimals, symbol)}</span>
    );
  } else {
    allowanceBody = (
      <span title={t('addressActivity.approvals.allowance.rawTitle')}>{approval.allowance}</span>
    );
  }

  const revoke = revokeHref(approval);

  return (
    <tr data-testid="approval-row">
      <td title={approval.token}>{symbol ?? cellText(approval.token)}</td>
      <td>
        <span className={kindBadge} data-testid="approval-kind">
          {kindLabel(kind)}
        </span>
      </td>
      <td
        title={
          kind === 'erc1155'
            ? t('addressActivity.approvals.operatorTitle', { address: approval.spender })
            : t('addressActivity.approvals.spenderTitle', { address: approval.spender })
        }
      >
        {cellText(approval.spender)}
      </td>
      <td>{kind === 'erc721' ? `#${approval.tokenId}` : '—'}</td>
      <td className={allowanceCell}>{allowanceBody}</td>
      <td>
        {revoke !== null ? (
          <a
            href={`/chain/${chainId}/contract/${approval.token}?tab=interact&revoke=${encodeURIComponent(revoke)}`}
            className={revokeLink}
          >
            <span data-testid="approval-revoke-link">{t('addressActivity.approvals.revoke')}</span>
          </a>
        ) : (
          <span title={t('addressActivity.approvals.nothingToRevokeTitle')}>—</span>
        )}
      </td>
    </tr>
  );
}

const HISTORY_MAX_THRESHOLD = 2n ** 128n;

function historyValueBody(
  event: ApprovalHistoryEvent,
  symbol: string | null,
  decimals: number | null,
): ReactNode {
  if (event.value === null) {
    return (
      <span title={t('addressActivity.approvals.history.noValueTitle')}>
        —
      </span>
    );
  }
  const amount = BigInt(event.value);
  if (amount >= HISTORY_MAX_THRESHOLD) {
    return (
      <span className={maxBadge} data-testid="approval-history-max" title={event.value}>
        {t('addressActivity.approvals.allowance.max')}
      </span>
    );
  }
  if (decimals !== null) {
    return <span title={event.value}>{formatRawUnits(amount, decimals, symbol)}</span>;
  }
  return (
    <span title={t('addressActivity.approvals.allowance.rawTitle')}>{event.value}</span>
  );
}

function ApprovalHistoryRow({
  event,
  symbol,
  decimals,
  chainId,
}: {
  event: ApprovalHistoryEvent;
  symbol: string | null;
  decimals: number | null;
  chainId: number;
}) {
  const kind = event.kind;

  return (
    <tr data-testid="approval-history-row">
      <td className={allowanceCell}>{formatNumber(event.blockNumber)}</td>
      <td>
        <TypedLink
          to={`/chain/${chainId}/tx/${event.txHash}`}
          className={linkStyle}
          title={event.txHash}
        >
          {formatHash(event.txHash)}
        </TypedLink>
      </td>
      <td title={event.token}>
        <TypedLink to={`/chain/${chainId}/token/${event.token}`} className={linkStyle}>
          {symbol ?? cellText(event.token)}
        </TypedLink>
      </td>
      <td>
        <span className={kindBadge}>{kindLabel(kind)}</span>
      </td>
      <td
        title={
          kind === 'erc1155'
            ? t('addressActivity.approvals.operatorTitle', { address: event.spender })
            : t('addressActivity.approvals.spenderTitle', { address: event.spender })
        }
      >
        {cellText(event.spender)}
      </td>
      <td className={allowanceCell}>{historyValueBody(event, symbol, decimals)}</td>
    </tr>
  );
}

function ApprovalHistory({
  history,
  historyTruncated,
  chainId,
  metas,
}: {
  history: ApprovalHistoryEvent[];
  historyTruncated: boolean;
  chainId: number;
  metas: Map<string, TokenMetadata> | undefined;
}) {
  return (
    <div className={historySection}>
      <Collapsible
        title={t('addressActivity.approvals.history.title')}
        badge={String(history.length)}
        className="approval-history-section"
      >
        <div className={approvalsTableWrap}>
          <table className={approvalsTable} data-testid="approval-history-table">
            <thead>
              <tr>
                <th>{t('addressActivity.approvals.col.block')}</th>
                <th>{t('addressActivity.approvals.col.tx')}</th>
                <th>{t('addressActivity.approvals.col.token')}</th>
                <th>{t('addressActivity.approvals.col.kind')}</th>
                <th>{t('addressActivity.approvals.col.spender')}</th>
                <th className={allowanceCell}>{t('addressActivity.approvals.col.value')}</th>
              </tr>
            </thead>
            <tbody>
              {history.map(event => {
                const meta = metas?.get(event.token);
                return (
                  <ApprovalHistoryRow
                    key={`${event.kind}:${event.approvalEvent}:${event.blockNumber}:${event.txHash}:${event.spender}`}
                    event={event}
                    symbol={meta?.symbol ?? null}
                    decimals={meta?.decimals ?? null}
                    chainId={chainId}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
        <ul className={approvalsCaveats} data-testid="approval-history-caveats">
          <li>{t('addressActivity.approvals.history.caveat.raw')}</li>
          {historyTruncated && (
            <li data-testid="approval-history-truncated">
              {t('addressActivity.approvals.history.caveat.truncated')}
            </li>
          )}
          <li>{t('addressActivity.approvals.history.caveat.values')}</li>
        </ul>
      </Collapsible>
    </div>
  );
}

export function ApprovalSection({ chainId, address }: ApprovalSectionProps): ReactNode {
  useLocale();
  const owner = useMemo(() => address.trim().toLowerCase(), [address]);

  const query = useApprovalsQuery([chainId, owner, undefined]);

  const data = ownResult(query.data, { chainId });

  const tokens = useMemo(() => {
    const kindByToken = new Map<string, ApprovalKind>();
    const contribute = (token: string, kind: ApprovalKind): void => {
      const existing = kindByToken.get(token);
      if (existing === undefined || (existing !== 'erc20' && kind === 'erc20')) {
        kindByToken.set(token, kind);
      }
    };
    for (const row of data?.approvals ?? []) contribute(row.token, row.kind ?? 'erc20');
    for (const event of data?.history ?? []) contribute(event.token, event.kind);
    return [...kindByToken.entries()].map(([address, kind]) => ({ address, kind }));
  }, [data]);
  const metas = useTokenMetadata(chainId, tokens);

  const revokeUrl = useCallback(() => `https://revoke.cash/address/${getAddress(owner)}`, [owner]);

  if (chainId <= 0 || owner === '') return null;

  let body: ReactNode;
  if (data !== undefined) {
    const rows = data.approvals;
    const scannedLabel = data.scannedAt !== undefined ? formatDateTime(data.scannedAt) : null;

    if (data.reason === 'allowance-read-failed' && rows.length === 0) {
      body = (
        <div className={approvalsNote} data-testid="approvals-degraded">
          {data.pairCount === 1
            ? t('addressActivity.approvals.degraded.one', {
                count: formatNumber(data.pairCount),
              })
            : t('addressActivity.approvals.degraded.other', {
                count: formatNumber(data.pairCount),
              })}
        </div>
      );
    } else if (rows.length === 0) {
      body = (
        <div className={approvalsNote} data-testid="approvals-empty">
          {data.coverage === 'scan-failed'
            ? t('addressActivity.approvals.empty.scanFailed')
            : data.coverage === 'partial'
              ? t('addressActivity.approvals.empty.partial')
              : t('addressActivity.approvals.empty.complete')}
        </div>
      );
    } else {
      body = (
        <>
          <div className={approvalsTableWrap}>
            <table className={approvalsTable} data-testid="approvals-table">
              <thead>
                <tr>
                  <th>{t('addressActivity.approvals.col.token')}</th>
                  <th>{t('addressActivity.approvals.col.kind')}</th>
                  <th>{t('addressActivity.approvals.col.spender')}</th>
                  <th>{t('addressActivity.approvals.col.tokenId')}</th>
                  <th className={allowanceCell}>{t('addressActivity.approvals.col.allowance')}</th>
                  <th>{t('addressActivity.approvals.revoke')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => {
                  const meta = metas?.get(row.token);
                  return (
                    <ApprovalRow
                      key={`${row.kind ?? 'erc20'}:${row.token}:${row.spender}:${row.tokenId ?? ''}`}
                      approval={row}
                      symbol={meta?.symbol ?? null}
                      decimals={meta?.decimals ?? null}
                      chainId={chainId}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className={approvalsCaveats} data-testid="approvals-caveats">
            <li>{t('addressActivity.approvals.caveat.discovered')}</li>
            <li>
              {t('addressActivity.approvals.caveat.window', {
                count: formatNumber(data.windowBlocks),
              })}
            </li>
            {data.truncated && (
              <li>
                {t('addressActivity.approvals.caveat.truncated', {
                  total: formatNumber(data.pairCount),
                })}
              </li>
            )}
            {data.coverage === 'partial' && (
              <li>{t('addressActivity.approvals.caveat.partial')}</li>
            )}
            {data.coverage === 'scan-failed' && (
              <li>{t('addressActivity.approvals.caveat.scanFailed')}</li>
            )}
            <li>{t('addressActivity.approvals.caveat.omitted')}</li>
          </ul>
        </>
      );
    }

    return (
      <Collapsible
        title={t('addressActivity.approvals.title')}
        defaultExpanded
        badge={String(data.pairCount)}
        className="approvals-section"
      >
        <div className={approvalsToolbar}>
          <span className={approvalsScannedAt}>
            {scannedLabel !== null
              ? t('addressActivity.approvals.scannedAt', { time: scannedLabel })
              : t('addressActivity.approvals.scanLabel')}
          </span>
          <a
            className={externalLink}
            href={revokeUrl()}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="approvals-revoke-link"
          >
            {t('addressActivity.approvals.manageOnRevoke')}
          </a>
        </div>
        {body}
        {(data.history?.length ?? 0) > 0 && (
          <ApprovalHistory
            history={data.history ?? []}
            historyTruncated={data.historyTruncated ?? false}
            chainId={chainId}
            metas={metas}
          />
        )}
      </Collapsible>
    );
  }

  if (query.loading) {
    return (
      <Collapsible title={t('addressActivity.approvals.title')} defaultExpanded>
        <span className={approvalsSkeleton} data-testid="approvals-skeleton" />
      </Collapsible>
    );
  }

  if (query.error !== undefined) {
    return (
      <Collapsible title={t('addressActivity.approvals.title')} defaultExpanded>
        <div className={approvalsUnavailable} data-testid="approvals-error">
          <span>
            {query.error instanceof ApiError && query.error.message
              ? t('addressActivity.approvals.unavailableWithReason', {
                  reason: query.error.message,
                })
              : t('addressActivity.approvals.unavailable')}
          </span>
          <Button
            variant="secondary"
            size="sm"
            data-testid="approvals-retry"
            onClick={() => {
              void query.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      </Collapsible>
    );
  }

  return null;
}
