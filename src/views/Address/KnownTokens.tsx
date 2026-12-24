import { css, cx } from '@linaria/core';
import { useMemo, type ReactNode } from 'react';
import { TypedLink } from '@native-router/react';

import { CopyableHash } from '@/components/ui/CopyableHash';
import { linkStyle } from '@/components/ui/DataTable';
import { InfoItem } from '@/components/ui/InfoGrid';
import { UsdValue } from '@/components/ui/UsdValue';
import { knownTokensForChain } from '@/config/knownTokens';
import { t, useLocale } from '@/i18n';
import {
  capKnownTokenRows,
  filterNonZeroKnownTokenBalances,
  orderKnownTokenRows,
  useKnownTokenBalances,
  type KnownTokenBalance,
} from '@/services/knownTokenBalances';
import { tokenAmountToUsd, useTokenUsdPrices, type UsdPriceSnapshot } from '@/services/prices';
import { ownResult } from '@/util/useQuery';
import { formatRawUnits } from '@/util/format';
import { useTokenMetas, type TokenMeta } from '@/views/Address/TokenTransfers';

const knownTokenRow = css`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--haze-space-1) var(--haze-space-2);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  margin-bottom: var(--haze-space-1);

  @media (max-width: 768px) {
    justify-content: flex-start;
  }
`;

const moreLink = css`
  display: block;
  margin: 0 0 var(--haze-space-1);
`;

const knownTokensEmpty = css`
  display: block;
  margin-bottom: var(--haze-space-2);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

const knownTokensCaveat = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

function KnownTokenRow({
  chainId,
  row,
  symbol,
  meta,
  price,
}: {
  chainId: number;
  row: KnownTokenBalance;
  symbol: string;
  meta: TokenMeta | undefined;
  price: UsdPriceSnapshot | undefined;
}) {
  const decimals = meta?.decimals;
  const amount =
    decimals !== undefined ? (
      <span title={t('address.knownTokens.baseUnitsTitle', { amount: row.balance.toString() })}>
        {formatRawUnits(row.balance, decimals)}
      </span>
    ) : (
      <span title={t('address.knownTokens.decimalsUnknownTitle')}>{row.balance.toString()}</span>
    );

  const usd =
    decimals !== undefined && price !== undefined
      ? tokenAmountToUsd(row.balance, decimals, price)
      : null;

  return (
    <div className={knownTokenRow}>
      <CopyableHash
        value={row.address}
        href={`/chain/${chainId}/token/${row.address}`}
        truncated={symbol}
      />
      {amount}
      {usd !== null && price !== undefined && <UsdValue usd={usd} price={price} />}
    </div>
  );
}

type KnownTokensProps = {
  chainId: number;
  address: string;
};

function KnownTokens({ chainId, address }: KnownTokensProps): ReactNode {
  useLocale();
  const curated = knownTokensForChain(chainId);
  const hints = useMemo(
    () => new Map(curated.map(token => [token.address.toLowerCase(), token.symbol])),
    [curated],
  );

  const owner = useMemo(() => address.trim().toLowerCase(), [address]);

  const query = useKnownTokenBalances(chainId, owner);

  const data = ownResult(query.data, { chainId, address: owner });

  const rows = useMemo(
    () => (data === undefined ? [] : filterNonZeroKnownTokenBalances(data.balances)),
    [data],
  );
  const rowTokens = useMemo(() => rows.map(row => row.address.toLowerCase()), [rows]);

  const metas = useTokenMetas(chainId, rowTokens);
  const prices = useTokenUsdPrices(chainId, rowTokens);

  const priced = useMemo(
    () =>
      orderKnownTokenRows(rows, row => {
        const lower = row.address.toLowerCase();
        const decimals = metas[lower]?.decimals;
        const price = prices?.get(lower);
        if (decimals === undefined || price === undefined) return null;
        return tokenAmountToUsd(row.balance, decimals, price);
      }),
    [rows, metas, prices],
  );
  const capped = useMemo(() => capKnownTokenRows(priced), [priced]);

  if (chainId <= 0 || curated.length === 0) return null;
  if (data === undefined) return null;

  return (
    <InfoItem label={t('address.section.knownTokens')}>
      <div>
        {capped.shown.map(row => {
          const lower = row.address.toLowerCase();
          return (
            <KnownTokenRow
              key={lower}
              chainId={chainId}
              row={row}
              symbol={metas[lower]?.symbol ?? hints.get(lower) ?? row.address}
              meta={metas[lower]}
              price={prices?.get(lower)}
            />
          );
        })}
        {capped.hidden > 0 && (
          <TypedLink
            to={`/chain/${chainId}/address/${address}`}
            search={{ tab: 'transfers' }}
            className={cx(linkStyle, moreLink)}
          >
            {t('address.knownTokens.more', { count: capped.hidden })}
          </TypedLink>
        )}
        {rows.length === 0 && (
          <span className={knownTokensEmpty}>
            {t('address.knownTokens.empty', { count: data.checked })}
          </span>
        )}
        <p className={knownTokensCaveat}>
          {t('address.knownTokens.caveat', { count: data.checked })}
        </p>
      </div>
    </InfoItem>
  );
}

export default KnownTokens;
