import { useCallback, useState } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { DataTable } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import {
  LazyCollapsibleHeader,
  lazyHeaderMetaStyle,
  lazyHeaderTitleRowStyle,
} from '@/components/ui/LazyCollapsibleHeader';
import { UsdValue } from '@/components/ui/UsdValue';
import { getChainSymbol, getNativeDecimals } from '@/config/chains';
import { t, useLocale } from '@/i18n';
import {
  nativeAmountToUsd,
  tokenAmountToUsd,
  useNativeUsdPrice,
  useTokenUsdPrices,
  type UsdPriceSnapshot,
} from '@/services/prices';
import { useTokenMetadata, type TokenMetadata } from '@/services/tokenMetadata';
import {
  buildBalanceChanges,
  type BalanceChangeGroup,
  type BalanceChangeRow,
} from '@/util/balanceChanges';
import { formatAmountPrecise, formatValuePrecise } from '@/util/format';
import type { StateDiff } from '@/util/stateDiffFormat';
import {
  fetchStateDiff,
  isStateDiffUnsupportedError,
  STATE_DIFF_BUDGET_MS,
} from '@/util/stateDiffRpc';
import type { DecodedTokenTransfer } from '@/util/tokenTransferDecode';
import { useLazyExpand } from '@/util/useLazyExpand';
import { TimeoutError } from '@/util/withTimeout';
import { truncatedAddress } from '@/views/Transactions/methodColumn';

import {
  balanceChangesAmountStyle,
  replayCaveatStyle,
  stateDiffMutedStyle,
  transferArrowStyle,
} from './styles';

const MINUS = '−';
const PLUS = '+';
const DASH = '—';

type CardState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'loaded'; diff: StateDiff }
  | { phase: 'unsupported' }
  | { phase: 'error'; timedOut: boolean };

type TokenDescriptor = {
  address: string;
  kind: 'erc20' | 'erc721' | 'erc1155';
};

type PriceCell = { usd: number; price: UsdPriceSnapshot };

const absBigInt = (value: bigint): bigint => (value < 0n ? -value : value);

const signedAmount = (delta: bigint, magnitude: string): string => {
  if (delta === 0n) return magnitude;
  return `${delta < 0n ? MINUS : PLUS}${magnitude}`;
};

const tokenDescriptors = (groups: BalanceChangeGroup[]): TokenDescriptor[] => {
  const byAddress = new Map<string, TokenDescriptor>();
  for (const group of groups) {
    for (const row of group.rows) {
      if (row.kind === 'native' || byAddress.has(row.token)) continue;
      byAddress.set(row.token, { address: row.token, kind: row.kind });
    }
  }
  return [...byAddress.values()];
};

const erc20Tokens = (groups: BalanceChangeGroup[]): string[] => {
  const tokens = new Set<string>();
  for (const group of groups) {
    for (const row of group.rows) {
      if (row.kind === 'erc20') tokens.add(row.token);
    }
  }
  return [...tokens];
};

function Arrow() {
  return (
    <span className={transferArrowStyle} aria-hidden="true">
      →
    </span>
  );
}

function ChangeCell({
  row,
  symbol,
  nativeDecimals,
  tokenMeta,
}: {
  row: BalanceChangeRow;
  symbol: string;
  nativeDecimals: number;
  tokenMeta: TokenMetadata | undefined;
}) {
  useLocale();
  const magnitude = absBigInt(row.delta);
  if (row.kind === 'native') {
    const label = signedAmount(row.delta, formatValuePrecise(magnitude, symbol, nativeDecimals));
    return (
      <td
        className={balanceChangesAmountStyle}
        title={t('txCards.unit.weiTitle', { value: row.delta.toString() })}
      >
        {label}
      </td>
    );
  }
  if (row.kind === 'erc20') {
    const decimals = tokenMeta?.decimals;
    const tokenSymbol = tokenMeta?.symbol;
    if (decimals === null || decimals === undefined) {
      const rawLabel = t('txCards.unit.rawUnits', {
        amount: signedAmount(row.delta, magnitude.toString()),
      });
      return (
        <td
          className={balanceChangesAmountStyle}
          title={t('txCards.unit.baseUnitsTitle', { value: row.delta.toString() })}
        >
          {rawLabel}
        </td>
      );
    }
    const symbolSuffix = tokenSymbol !== null && tokenSymbol !== undefined ? ` ${tokenSymbol}` : '';
    const label = signedAmount(
      row.delta,
      `${formatAmountPrecise(magnitude, decimals)}${symbolSuffix}`,
    );
    return (
      <td
        className={balanceChangesAmountStyle}
        title={t('txCards.unit.baseUnitsTitle', { value: row.delta.toString() })}
      >
        {label}
      </td>
    );
  }
  return (
    <td className={balanceChangesAmountStyle}>{signedAmount(row.delta, magnitude.toString())}</td>
  );
}

function BeforeAfterCell({
  row,
  symbol,
  nativeDecimals,
}: {
  row: BalanceChangeRow;
  symbol: string;
  nativeDecimals: number;
}) {
  useLocale();
  if (row.kind !== 'native') {
    return (
      <td className={balanceChangesAmountStyle}>
        <span className={stateDiffMutedStyle} title={t('txCards.balance.tokenBeforeAfterTitle')}>
          {DASH}
        </span>
      </td>
    );
  }
  return (
    <td className={balanceChangesAmountStyle}>
      <span title={t('txCards.unit.weiTitle', { value: row.from.toString() })}>
        {formatValuePrecise(row.from, symbol, nativeDecimals)}
      </span>{' '}
      <Arrow />{' '}
      <span title={t('txCards.unit.weiTitle', { value: row.to.toString() })}>
        {formatValuePrecise(row.to, symbol, nativeDecimals)}
      </span>
    </td>
  );
}

function UsdCell({
  row,
  tokenMeta,
  nativePrice,
  erc20Prices,
}: {
  row: BalanceChangeRow;
  tokenMeta: TokenMetadata | undefined;
  nativePrice: UsdPriceSnapshot | null | undefined;
  erc20Prices: Map<string, UsdPriceSnapshot> | undefined;
}) {
  const magnitude = absBigInt(row.delta);
  let cell: PriceCell | null = null;
  if (row.kind === 'native') {
    if (nativePrice !== null && nativePrice !== undefined) {
      cell = { usd: nativeAmountToUsd(magnitude, nativePrice), price: nativePrice };
    }
  } else if (row.kind === 'erc20') {
    const decimals = tokenMeta?.decimals;
    const price = erc20Prices?.get(row.token);
    if (decimals !== null && decimals !== undefined && price !== undefined) {
      cell = { usd: tokenAmountToUsd(magnitude, decimals, price), price };
    }
  }
  if (cell === null) {
    return (
      <td>
        <span className={stateDiffMutedStyle}>{DASH}</span>
      </td>
    );
  }
  return (
    <td>
      <UsdValue usd={cell.usd} price={cell.price} />
    </td>
  );
}

function BalanceChangesTable({
  chainId,
  groups,
}: {
  chainId: number;
  groups: BalanceChangeGroup[];
}) {
  useLocale();
  const symbol = getChainSymbol(chainId);
  const nativeDecimals = getNativeDecimals(chainId);
  const metadata = useTokenMetadata(chainId, tokenDescriptors(groups));
  const nativePrice = useNativeUsdPrice(chainId);
  const erc20Prices = useTokenUsdPrices(chainId, erc20Tokens(groups));

  return (
    <DataTable ariaLabel={t('txCards.balance.tableLabel')}>
      <thead>
        <tr>
          <th>{t('txCards.col.address')}</th>
          <th>{t('txCards.col.asset')}</th>
          <th>{t('txCards.col.change')}</th>
          <th>{t('txCards.col.beforeAfter')}</th>
          <th>{t('txCards.col.usd')}</th>
        </tr>
      </thead>
      <tbody>
        {groups.map(group =>
          group.rows.map((row, index) => {
            const tokenMeta = row.kind === 'native' ? undefined : metadata?.get(row.token);
            const tokenName =
              tokenMeta?.symbol ?? (row.kind === 'native' ? '' : truncatedAddress(row.token));
            const assetLabel =
              row.kind === 'native'
                ? symbol
                : row.kind === 'erc20'
                  ? tokenName
                  : `${tokenName} #${row.tokenId}`;
            return (
              <tr key={`${group.address}:${index}`} data-testid="balance-changes-row">
                {index === 0 && (
                  <td rowSpan={group.rows.length}>
                    <CopyableHash
                      value={group.address}
                      truncated={truncatedAddress(group.address)}
                      href={`/chain/${chainId}/address/${group.address}`}
                    />
                  </td>
                )}
                <td>
                  {row.kind === 'native' ? (
                    assetLabel
                  ) : (
                    <CopyableHash
                      value={row.token}
                      truncated={assetLabel}
                      href={`/chain/${chainId}/contract/${row.token}`}
                    />
                  )}
                </td>
                <ChangeCell
                  row={row}
                  symbol={symbol}
                  nativeDecimals={nativeDecimals}
                  tokenMeta={tokenMeta}
                />
                <BeforeAfterCell row={row} symbol={symbol} nativeDecimals={nativeDecimals} />
                <UsdCell
                  row={row}
                  tokenMeta={tokenMeta}
                  nativePrice={nativePrice}
                  erc20Prices={erc20Prices}
                />
              </tr>
            );
          }),
        )}
      </tbody>
    </DataTable>
  );
}

export function BalanceChangesCard({
  chainId,
  txHash,
  transfers,
}: {
  chainId: number;
  txHash: string;
  transfers: DecodedTokenTransfer[];
}) {
  useLocale();
  const [state, setState] = useState<CardState>({ phase: 'idle' });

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
      const diff = await fetchStateDiff(chainId, txHash);
      if (!isCurrent(seq)) return;
      setState({ phase: 'loaded', diff });
    } catch (err) {
      if (!isCurrent(seq)) return;
      if (isStateDiffUnsupportedError(err)) setState({ phase: 'unsupported' });
      else setState({ phase: 'error', timedOut: err instanceof TimeoutError });
    }
  }, [chainId, txHash, claim, isCurrent]);

  const groups = state.phase === 'loaded' ? buildBalanceChanges(state.diff, transfers) : null;
  const headerMeta =
    groups === null
      ? null
      : t('txCards.balance.meta', {
          addresses: groups.length,
          changes: groups.reduce((total, group) => total + group.rows.length, 0),
        });

  return (
    <Card>
      <CardHeader>
        <LazyCollapsibleHeader
          expanded={expanded}
          onToggle={handleToggle}
          onKeyDown={handleKeyDown}
          testId="balance-changes-header"
        >
          <div className={lazyHeaderTitleRowStyle}>
            <CardTitle>{t('txCards.balance.title')}</CardTitle>
            {headerMeta !== null && <span className={lazyHeaderMetaStyle}>{headerMeta}</span>}
          </div>
        </LazyCollapsibleHeader>
      </CardHeader>
      {expanded && (
        <CardContent>
          {state.phase === 'loading' && (
            <p className={stateDiffMutedStyle}>{t('txCards.balance.fetching')}</p>
          )}
          {state.phase === 'unsupported' && (
            <p className={stateDiffMutedStyle} data-testid="balance-changes-unsupported">
              {t('txCards.balance.unsupported')}
            </p>
          )}
          {state.phase === 'error' && (
            <ErrorState
              message={
                state.timedOut
                  ? t('txCards.balance.timeout', { seconds: STATE_DIFF_BUDGET_MS / 1000 })
                  : t('txCards.balance.fetchFailed')
              }
              onRetry={() => void runFetch()}
            />
          )}
          {groups !== null && groups.length === 0 && (
            <p className={stateDiffMutedStyle} data-testid="balance-changes-empty">
              {t('txCards.balance.empty')}
            </p>
          )}
          {groups !== null && groups.length > 0 && (
            <>
              <BalanceChangesTable chainId={chainId} groups={groups} />
              <p className={replayCaveatStyle} data-testid="balance-changes-caveat">
                {t('txCards.balance.caveat')}
              </p>
            </>
          )}
        </CardContent>
      )}
    </Card>
  );
}
