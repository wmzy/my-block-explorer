import { useMemo } from 'react';

import { Badge } from '@/components/ui/Badge';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';

import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

import { truncatedAddress } from '@/views/Transactions/methodColumn';

import { useTokenMetadata } from '@/services/tokenMetadata';

import type { DecodedTokenTransfer } from '@/util/tokenTransferDecode';
import { formatTokenAmount } from '@/util/format';

import { transferAmountStyle, transferArrowStyle, transferMetaStyle, transferRowStyle } from './styles';

const transferKindLabel: Record<DecodedTokenTransfer['kind'], string> = {
  erc20: 'ERC-20',
  erc721: 'ERC-721',
  erc1155_single: 'ERC-1155',
  erc1155_batch: 'ERC-1155',
};

function TransferAmount({
  transfer,
  decimals,
  symbol,
}: {
  transfer: DecodedTokenTransfer;
  decimals: number | null | undefined;
  symbol: string | null | undefined;
}) {
  useLocale();
  if (transfer.kind === 'erc20') {
    const body =
      decimals === null || decimals === undefined
        ? t('txCards.unit.rawUnits', { amount: transfer.value })
        : formatTokenAmount(BigInt(transfer.value), decimals);
    return (
      <span className={transferAmountStyle} title={t('txCards.unit.baseUnitsTitle', { value: transfer.value })}>
        {body}
        {symbol ? ` ${symbol}` : ''}
      </span>
    );
  }
  if (transfer.kind === 'erc721') {
    return (
      <span className={transferAmountStyle}>
        {t('txCards.transfers.tokenId', { id: transfer.tokenId })}
        {symbol ? ` ${symbol}` : ''}
      </span>
    );
  }
  if (transfer.kind === 'erc1155_single') {
    const label = t('txCards.transfers.idAmount', { id: transfer.id, amount: transfer.amount });
    return (
      <span className={transferAmountStyle} title={label}>
        {label}
        {symbol ? ` ${symbol}` : ''}
      </span>
    );
  }
  return (
    <span className={transferAmountStyle}>
      {transfer.ids
        .map((id, i) => {
          const label = t('txCards.transfers.idAmount', { id, amount: transfer.amounts[i] ?? '?' });
          return `${label}${symbol ? ` ${symbol}` : ''}`;
        })
        .join(' • ')}
    </span>
  );
}

export function TokenTransfersCard({
  chainId,
  transfers,
}: {
  chainId: number;
  transfers: DecodedTokenTransfer[];
}) {
  useLocale();
  const tokens = useMemo(() => {
    const byAddress = new Map<string, { address: string; kind: 'erc20' | 'erc721' | 'erc1155' }>();
    for (const transfer of transfers) {
      const key = transfer.token.toLowerCase();
      if (!byAddress.has(key)) {
        const kind =
          transfer.kind === 'erc20' ? 'erc20' : transfer.kind === 'erc721' ? 'erc721' : 'erc1155';
        byAddress.set(key, { address: transfer.token, kind });
      }
    }
    return [...byAddress.values()];
  }, [transfers]);

  const metadata = useTokenMetadata(chainId, tokens);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('txCards.transfers.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {transfers.map((transfer, index) => {
          const tokenMeta = metadata?.get(transfer.token.toLowerCase());
          return (
            <div
              className={transferRowStyle}
              key={`${transfer.token}-${transfer.from}-${transfer.to}-${index}`}
            >
              <Badge variant="default" size="sm">
                {transferKindLabel[transfer.kind]}
              </Badge>
              <CopyableHash
                value={transfer.from}
                truncated={truncatedAddress(transfer.from)}
                href={`/chain/${chainId}/address/${transfer.from}`}
              />
              <span className={transferArrowStyle} aria-hidden="true">
                →
              </span>
              <CopyableHash
                value={transfer.to}
                truncated={truncatedAddress(transfer.to)}
                href={`/chain/${chainId}/address/${transfer.to}`}
              />
              <TransferAmount
                transfer={transfer}
                decimals={tokenMeta?.decimals}
                symbol={tokenMeta?.symbol}
              />
              <span className={transferMetaStyle}>
                {richMessage('txCards.transfers.tokenOf', {
                  token: (
                    <CopyableHash
                      value={transfer.token}
                      truncated={truncatedAddress(transfer.token)}
                      href={`/chain/${chainId}/contract/${transfer.token}`}
                    />
                  ),
                })}
              </span>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
