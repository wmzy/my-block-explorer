import { useEffect, useRef, useState } from 'react';
import { css } from '@linaria/core';
import { TypedLink, useSearch, useSetSearch } from '@native-router/react';
import { erc20Abi } from 'viem';
import { Alert } from 'haze-ui';
import {
  useTokenTransfers,
  requestTokenTransfersRefresh,
  type TokenTransfer,
  type TransferScanMode,
} from '@/services/tokenTransfers';
import { useTokenOverview } from '@/services/tokenMetadata';
import { classifyTokenOverview } from '@/services/tokenClassification';
import { createRpcClient } from '@/util/realTimeData';
import { MAX_WINDOW_BLOCKS } from '@/util/scanLadder';
import { checkAddressValidity } from '@/util/addressValidity';
import {
  addressSearchSchema,
  clampPage,
  shouldPinTransfersPage,
  type TransferStandardId,
} from '@/views/Address/search';
import { getExternalToolLinks } from '@/config/externalTools';
import {
  cellText,
  formatBigInt,
  formatHash,
  formatNumber,
  formatRawUnits,
  formatRelativeTime,
} from '@/util/format';
import { DataTable, Pagination, linkStyle } from '@/components/ui/DataTable';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState, EmptyState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { ExternalLinks } from '@/components/ui/ExternalLinks';
import { t, useLocale } from '@/i18n';

export const TRANSFER_LIMIT = 25;

const valueCell = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
`;

const mutedValue = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const bannerLinks = css`
  margin: var(--haze-space-2) 0 var(--haze-space-3);
`;

const windowNote = css`
  margin: 0 0 var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const scanNote = css`
  margin: 0 0 var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const modeToggle = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-2);
  margin: 0 0 var(--haze-space-3);
`;

const standardFilterRow = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-2);
  margin: 0 0 var(--haze-space-3);
`;

const STANDARD_FILTERS: readonly (TransferStandardId | undefined)[] = [
  undefined,
  'erc20',
  'erc721',
  'erc1155',
];

const standardFilterLabel = (id: TransferStandardId | undefined): string => {
  if (id === 'erc20') return t('addressActivity.tokenTransfers.standard.erc20');
  if (id === 'erc721') return t('addressActivity.tokenTransfers.standard.erc721');
  if (id === 'erc1155') return t('addressActivity.tokenTransfers.standard.erc1155');
  return t('addressActivity.tokenTransfers.standard.all');
};

const invalidAddressNote = css`
  margin: 0 0 var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const timestampLegend = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const emptyPageCell = css`
  color: var(--haze-color-text-muted);
  text-align: center;
`;

const formatIntegerAmount = (raw: string): string =>
  /^\d+$/.test(raw) ? formatBigInt(BigInt(raw)) : raw;

export type TokenMeta = {
  symbol?: string;
  decimals?: number;
};

const tokenMetaCache = new Map<string, TokenMeta>();
const tokenMetaPending = new Map<string, Promise<TokenMeta>>();

async function loadTokenMeta(chainId: number, token: string): Promise<TokenMeta> {
  try {
    const client = await createRpcClient(chainId);
    const address = token as `0x${string}`;
    const symbol = await client
      .readContract({ address, abi: erc20Abi, functionName: 'symbol' })
      .then(
        s => String(s),
        () => undefined,
      );
    const decimals = await client
      .readContract({ address, abi: erc20Abi, functionName: 'decimals' })
      .then(
        d => Number(d),
        () => undefined,
      );
    return { symbol, decimals };
  } catch {
    return {};
  }
}

function startTokenMetaLoad(chainId: number, token: string, key: string): Promise<TokenMeta> {
  const pending = loadTokenMeta(chainId, token).then(
    meta => {
      tokenMetaCache.set(key, meta);
      tokenMetaPending.delete(key);
      return meta;
    },
    () => {
      const meta: TokenMeta = {};
      tokenMetaCache.set(key, meta);
      tokenMetaPending.delete(key);
      return meta;
    },
  );
  tokenMetaPending.set(key, pending);
  return pending;
}

function useTokenMeta(chainId: number, token: string): TokenMeta | undefined {
  const key = token ? `${chainId}:${token.toLowerCase()}` : '';
  const [meta, setMeta] = useState<TokenMeta | undefined>(() =>
    key ? tokenMetaCache.get(key) : undefined,
  );
  useEffect(() => {
    if (!key) return;
    const cached = tokenMetaCache.get(key);
    if (cached) {
      setMeta(cached);
      return;
    }
    let cancelled = false;
    const pending = tokenMetaPending.get(key) ?? startTokenMetaLoad(chainId, token, key);
    pending.then(resolved => {
      if (!cancelled) setMeta(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [key, chainId, token]);
  return meta;
}

export function useTokenMetas(
  chainId: number,
  tokens: readonly string[],
): Record<string, TokenMeta | undefined> {
  const tokensKey = tokens.join(',');
  const [metas, setMetas] = useState<Record<string, TokenMeta | undefined>>(() => {
    const seeded: Record<string, TokenMeta | undefined> = {};
    for (const token of tokens) {
      if (!token) continue;
      const lower = token.toLowerCase();
      seeded[lower] = tokenMetaCache.get(`${chainId}:${lower}`);
    }
    return seeded;
  });
  useEffect(() => {
    if (tokensKey === '') {
      setMetas({});
      return;
    }
    const state = { cancelled: false };
    for (const token of tokensKey.split(',')) {
      if (!token) continue;
      const lower = token.toLowerCase();
      const key = `${chainId}:${lower}`;
      const cached = tokenMetaCache.get(key);
      if (cached) {
        setMetas(prev => (prev[lower] === cached ? prev : { ...prev, [lower]: cached }));
        continue;
      }
      const pending = tokenMetaPending.get(key) ?? startTokenMetaLoad(chainId, token, key);
      pending.then(resolved => {
        if (state.cancelled) return;
        setMetas(prev => ({ ...prev, [lower]: resolved }));
      });
    }
    return () => {
      state.cancelled = true;
    };
  }, [tokensKey, chainId]);
  return metas;
}

function StandardPill({
  transfer,
  meta,
}: {
  transfer: TokenTransfer;
  meta: TokenMeta | undefined;
}) {
  let label: string;
  if (transfer.standard === 'erc1155-single') label = t('addressActivity.tokenTransfers.standard.erc1155');
  else if (transfer.standard === 'erc1155-batch') label = t('addressActivity.tokenTransfers.standard.erc1155Batch');
  else if (meta?.decimals !== undefined) label = t('addressActivity.tokenTransfers.standard.erc20');
  else if (meta?.symbol !== undefined) label = t('addressActivity.tokenTransfers.standard.erc721');
  else label = t('addressActivity.tokenTransfers.standard.erc20Or721');
  return (
    <Badge variant="default" size="sm">
      {label}
    </Badge>
  );
}

function AmountCell({ transfer, meta }: { transfer: TokenTransfer; meta: TokenMeta | undefined }) {
  if (transfer.standard === 'erc1155-single') {
    const id = transfer.tokenIds?.[0];
    const rawAmount = transfer.amounts?.[0] ?? transfer.value;
    const amount = formatIntegerAmount(rawAmount);
    return (
      <td className={valueCell}>
        {id !== undefined
          ? t('addressActivity.tokenTransfers.amount.tokenId', { id })
          : t('addressActivity.tokenTransfers.amount.tokenIdUnknown')}{' '}
        ×{' '}
        {amount !== rawAmount ? <span title={rawAmount}>{amount}</span> : amount}
      </td>
    );
  }
  if (transfer.standard === 'erc1155-batch') {
    const ids = transfer.tokenIds;
    return (
      <td className={valueCell}>
        {!ids || ids.length === 0
          ? t('addressActivity.tokenTransfers.amount.idsUnknown', { value: transfer.value })
          : ids.length === 1
            ? t('addressActivity.tokenTransfers.amount.tokenId', { id: ids[0] })
            : t('addressActivity.tokenTransfers.amount.idBatch', {
                id: ids[0],
                more: ids.length - 1,
              })}
      </td>
    );
  }
  if (meta?.decimals !== undefined) {
    try {
      return (
        <td className={valueCell}>{formatRawUnits(transfer.value, meta.decimals, meta.symbol)}</td>
      );
    } catch {
      // Non-numeric value: fall through to the raw fallback below.
    }
  }
  if (meta !== undefined && meta.decimals === undefined && meta.symbol !== undefined) {
    return (
      <td className={valueCell}>
        {t('addressActivity.tokenTransfers.amount.tokenIdValue', {
          value: transfer.value,
          symbol: meta.symbol,
        })}
      </td>
    );
  }
  return (
    <td className={valueCell}>
      <span>{transfer.value}</span> <span className={mutedValue}>{cellText(transfer.token)}</span>
    </td>
  );
}

function TransferRow({
  chainId,
  transfer,
  holder,
}: {
  chainId: number;
  transfer: TokenTransfer;
  holder: string;
}) {
  const meta = useTokenMeta(chainId, transfer.standard === 'erc20-or-erc721' ? transfer.token : '');
  const holderLower = holder.toLowerCase();
  const isSelfTransfer =
    transfer.from.toLowerCase() === holderLower && transfer.to.toLowerCase() === holderLower;
  return (
    <tr>
      <td>
        <CopyableHash
          value={transfer.txHash}
          truncated={formatHash(transfer.txHash)}
          href={`/chain/${chainId}/tx/${transfer.txHash}`}
        />
      </td>
      <td>
        <TypedLink to={`/chain/${chainId}/block/${transfer.blockNumber}`} className={linkStyle}>
          {formatNumber(transfer.blockNumber)}
        </TypedLink>
      </td>
      <td title={t('addressActivity.tokenTransfers.timestampTitle')}>—</td>
      <td>
        {transfer.direction === 'none' ? (
          <span title={t('addressActivity.tokenTransfers.direction.noneTitle')}>
            <Badge variant="default" size="sm">
              —
            </Badge>
          </span>
        ) : isSelfTransfer ? (
          <span title={t('addressActivity.tokenTransfers.direction.selfTitle')}>
            <Badge variant="default" size="sm">
              {t('addressActivity.tokenTransfers.direction.self')}
            </Badge>
          </span>
        ) : (
          <Badge variant={transfer.direction === 'in' ? 'success' : 'error'} size="sm">
            {transfer.direction === 'in'
              ? t('addressActivity.tokenTransfers.direction.in')
              : t('addressActivity.tokenTransfers.direction.out')}
          </Badge>
        )}
      </td>
      <td>
        <CopyableHash
          value={transfer.token}
          truncated={meta?.symbol ?? cellText(transfer.token)}
          href={`/chain/${chainId}/contract/${transfer.token}`}
        />
      </td>
      <td>
        <StandardPill transfer={transfer} meta={meta} />
      </td>
      <td>
        <CopyableHash
          value={transfer.from}
          truncated={cellText(transfer.from)}
          href={`/chain/${chainId}/address/${transfer.from}`}
        />
      </td>
      <td>
        <CopyableHash
          value={transfer.to}
          truncated={cellText(transfer.to)}
          href={`/chain/${chainId}/address/${transfer.to}`}
        />
      </td>
      <AmountCell transfer={transfer} meta={meta} />
    </tr>
  );
}

type TokenTransfersProps = {
  chainId: number;
  address: string;
  isContract?: boolean;
  refreshSignal?: number;
  onRefreshed?: () => void;
};

export default function TokenTransfers({
  chainId,
  address,
  isContract,
  refreshSignal = 0,
  onRefreshed,
}: TokenTransfersProps) {
  useLocale();
  const setSearch = useSetSearch(addressSearchSchema);
  const {
    ttPage: ttPageParam,
    ttWindow: ttWindowParam,
    ttStandard: ttStandardParam,
  } = useSearch(addressSearchSchema);
  const page = clampPage(ttPageParam);
  const setPage = (next: number) => {
    void setSearch(prev => ({
      ...prev,
      tab: 'transfers',
      ttPage: String(clampPage(next)),
    }));
  };
  const standardFilter = ttStandardParam;
  const setStandardFilter = (next: TransferStandardId | undefined) => {
    void setSearch(prev => {
      const merged: Record<string, string | string[]> = { ...prev, tab: 'transfers' };
      if (next === undefined) {
        delete merged.ttStandard;
      } else {
        merged.ttStandard = next;
      }
      return merged;
    });
  };
  const searchWindow = ttWindowParam;

  const tokenReads = useTokenOverview(chainId, address, isContract === true);
  const isTokenContract = classifyTokenOverview(tokenReads) !== null;
  const [participantView, setParticipantView] = useState(false);

  const addressIdentity = `${chainId}:${address}`;
  const addressIdentityRef = useRef(addressIdentity);
  if (addressIdentityRef.current !== addressIdentity) {
    addressIdentityRef.current = addressIdentity;
    setParticipantView(false);
  }
  const scanMode: TransferScanMode = isTokenContract && !participantView ? 'token' : 'participant';
  const switchMode = (next: TransferScanMode) => {
    if (next === scanMode) return;
    setParticipantView(next === 'participant');
    if (page !== 1) {
      void setSearch(prev => ({ ...prev, tab: 'transfers', ttPage: '1' }));
    }
  };

  const cursor = String((page - 1) * TRANSFER_LIMIT);
  const query = useTokenTransfers(chainId, address, cursor, TRANSFER_LIMIT, searchWindow, scanMode);

  const data =
    query.data !== undefined && (query.data.mode === undefined || query.data.mode === scanMode)
      ? query.data
      : undefined;

  const transfers = data?.transfers ?? [];
  const visibleTransfers =
    standardFilter === undefined
      ? transfers
      : transfers.filter(transfer => transfer.logStandard === standardFilter);
  const coverage = data?.coverage;
  const windowBlocks = data?.windowBlocks;
  const scannedAt = data?.scannedAt;
  const windowLabel = windowBlocks !== undefined ? formatNumber(windowBlocks) : undefined;
  const windowPhrase = (): string =>
    windowLabel !== undefined
      ? t('addressActivity.tokenTransfers.windowBlocks', { count: windowLabel })
      : t('addressActivity.tokenTransfers.windowCappedBlocks');
  const hasNext = data ? data.nextCursor !== null : false;
  const externalToolLinks = getExternalToolLinks(chainId, address);

  const pageBeyondData = shouldPinTransfersPage(
    {
      hasData: data !== undefined,
      loading: query.loading,
      hasError: query.error !== undefined,
    },
    transfers.length,
    page,
  );
  useEffect(() => {
    if (!pageBeyondData) return;
    void setSearch(prev => ({ ...prev, tab: 'transfers', ttPage: '1' }), {
      replace: true,
    });
  }, [pageBeyondData, setSearch]);

  const searchWindowAtCap = windowBlocks !== undefined && windowBlocks >= MAX_WINDOW_BLOCKS;
  const nextSearchWindow =
    windowBlocks !== undefined ? Math.min(windowBlocks * 4, MAX_WINDOW_BLOCKS) : MAX_WINDOW_BLOCKS;

  const retryFresh = () => {
    requestTokenTransfersRefresh(chainId, address, searchWindow, scanMode);
    void query.refetch();
  };

  const appliedSignal = useRef(refreshSignal);
  useEffect(() => {
    if (refreshSignal === appliedSignal.current) return;
    appliedSignal.current = refreshSignal;
    requestTokenTransfersRefresh(chainId, address, searchWindow, scanMode);
    void Promise.resolve(query.refetch()).finally(() => onRefreshed?.());
  }, [refreshSignal, query, onRefreshed, chainId, address, searchWindow, scanMode]);

  if (query.loading && !query.data) {
    return <LoadingState message={t('addressActivity.tokenTransfers.scanning')} />;
  }

  return (
    <>
      {isTokenContract && (
        <div
          className={modeToggle}
          role="group"
          aria-label={t('addressActivity.tokenTransfers.modeGroupLabel')}
        >
          <Button
            variant={scanMode === 'token' ? 'primary' : 'secondary'}
            size="sm"
            disabled={scanMode === 'token'}
            title={t('addressActivity.tokenTransfers.mode.tokenTitle')}
            onClick={() => switchMode('token')}
          >
            {t('addressActivity.tokenTransfers.mode.token')}
          </Button>
          <Button
            variant={scanMode === 'participant' ? 'primary' : 'secondary'}
            size="sm"
            disabled={scanMode === 'participant'}
            title={t('addressActivity.tokenTransfers.mode.participantTitle')}
            onClick={() => switchMode('participant')}
          >
            {t('addressActivity.tokenTransfers.mode.participant')}
          </Button>
        </div>
      )}

      <div
        className={standardFilterRow}
        role="group"
        aria-label={t('addressActivity.tokenTransfers.standardGroupLabel')}
      >
        {STANDARD_FILTERS.map(filter => (
          <Button
            key={String(filter)}
            variant={standardFilter === filter ? 'primary' : 'secondary'}
            size="sm"
            disabled={standardFilter === filter}
            onClick={() => setStandardFilter(filter)}
          >
            {standardFilterLabel(filter)}
          </Button>
        ))}
      </div>

      {query.loading && query.data && (
        <LoadingState message={t('addressActivity.tokenTransfers.loadingPage')} />
      )}

      {!query.loading && !query.error && scannedAt !== undefined && (
        <p className={scanNote}>
          {t('addressActivity.tokenTransfers.scanned', { time: formatRelativeTime(scannedAt) })}
        </p>
      )}

      {query.error &&
        (!checkAddressValidity(address).valid ? (
          <p className={invalidAddressNote}>{t('addressActivity.tokenTransfers.invalidAddress')}</p>
        ) : (
          <ErrorState
            message={query.error.message}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ))}

      {!query.loading && !query.error && coverage === 'partial' && (
        <>
          <Alert variant="warning">
            {transfers.length === 0
              ? t('addressActivity.tokenTransfers.partialEmpty', { window: windowPhrase() })
              : t('addressActivity.tokenTransfers.partial', { window: windowPhrase() })}
          </Alert>
          <div className={bannerLinks}>
            <Button variant="secondary" size="sm" loading={query.fetching} onClick={retryFresh}>
              {t('common.retry')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={searchWindowAtCap}
              title={
                searchWindowAtCap ? t('addressActivity.tokenTransfers.searchDeeperCapTitle') : undefined
              }
              loading={query.fetching}
              onClick={() => {
                requestTokenTransfersRefresh(chainId, address, nextSearchWindow, scanMode);
                void setSearch(prev => ({
                  ...prev,
                  tab: 'transfers',
                  ttWindow: String(nextSearchWindow),
                }));
              }}
            >
              {t('addressActivity.tokenTransfers.searchDeeper')}
            </Button>
          </div>
        </>
      )}

      {!query.loading && !query.error && coverage === 'complete' && windowLabel && (
        <p className={windowNote}>
          {t('addressActivity.tokenTransfers.completeWindow', { window: windowLabel })}
        </p>
      )}

      {!query.loading &&
        !query.error &&
        transfers.length === 0 &&
        coverage === 'complete' &&
        page === 1 && <Alert variant="info">{t('addressActivity.tokenTransfers.empty')}</Alert>}

      {!query.loading &&
        !query.error &&
        data !== undefined &&
        transfers.length === 0 &&
        coverage === undefined && (
        <>
          <Alert variant="warning">{t('addressActivity.tokenTransfers.sourceUnknown')}</Alert>
          <div className={bannerLinks}>
            <ExternalLinks links={externalToolLinks} />
          </div>
        </>
      )}

      {!query.loading && !query.error && transfers.length === 0 && isContract === true && (
        <div className={bannerLinks}>
          <TypedLink to={`/chain/${chainId}/contract/${address}/events`} className={linkStyle}>
            {t('addressActivity.tokenTransfers.indexContractEvents')}
          </TypedLink>
        </div>
      )}

      {(transfers.length > 0 || page > 1) && (
        <>
          {standardFilter !== undefined && visibleTransfers.length === 0 && transfers.length > 0 ? (
            <EmptyState
              message={t('addressActivity.tokenTransfers.noStandardTransfers', {
                standard: standardFilterLabel(standardFilter),
              })}
            />
          ) : (
            <>
              <DataTable>
                <thead>
                  <tr>
                    <th>{t('addressActivity.tokenTransfers.col.txHash')}</th>
                    <th>{t('addressActivity.tokenTransfers.col.block')}</th>
                    <th title={t('addressActivity.tokenTransfers.timestampTitle')}>
                      {t('addressActivity.tokenTransfers.col.age')}
                    </th>
                    <th>{t('addressActivity.tokenTransfers.col.direction')}</th>
                    <th>{t('addressActivity.tokenTransfers.col.token')}</th>
                    <th>{t('addressActivity.tokenTransfers.col.standard')}</th>
                    <th>{t('addressActivity.tokenTransfers.col.from')}</th>
                    <th>{t('addressActivity.tokenTransfers.col.to')}</th>
                    <th>{t('addressActivity.tokenTransfers.col.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTransfers.map(transfer => (
                    <TransferRow
                      key={`${transfer.txHash}-${transfer.logIndex}`}
                      chainId={chainId}
                      transfer={transfer}
                      holder={address}
                    />
                  ))}
                  {transfers.length === 0 && (
                    <tr>
                      <td className={emptyPageCell} colSpan={9}>
                        {t('addressActivity.tokenTransfers.emptyPage')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </DataTable>
              <p className={timestampLegend}>
                {t('addressActivity.tokenTransfers.timestampLegend')}
              </p>
            </>
          )}
          <Pagination
            page={page}
            hasPrev={page > 1}
            hasNext={hasNext}
            onPrev={() => setPage(page - 1)}
            onNext={() => setPage(page + 1)}
          />
        </>
      )}
    </>
  );
}
