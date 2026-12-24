import { CopyableHash } from '@/components/ui/CopyableHash';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';

import { t, useLocale } from '@/i18n';

import { truncatedAddress } from '@/views/Transactions/methodColumn';

import type { RpcTxAuthorization } from '@/util/blockRpcData';
import { formatNumber } from '@/util/format';

import { transferRowStyle } from './styles';

export function AuthorizationsCard({
  chainId,
  authorizations,
}: {
  chainId: number;
  authorizations: RpcTxAuthorization[];
}) {
  useLocale();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('txCards.auth.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {authorizations.map((authorization, index) => (
          <div
            className={transferRowStyle}
            key={`${authorization.address}-${authorization.nonce}-${index}`}
          >
            <InfoGrid>
              {authorization.authority ? (
                <InfoItem label={t('txCards.label.authority')}>
                  <CopyableHash
                    value={authorization.authority}
                    truncated={truncatedAddress(authorization.authority)}
                    href={`/chain/${chainId}/address/${authorization.authority}`}
                  />
                </InfoItem>
              ) : (
                <InfoItem label={t('txCards.label.authority')}>
                  <span title={t('txCards.auth.notReportedTitle')}>
                    {t('txCards.auth.notReported')}
                  </span>
                </InfoItem>
              )}
              <InfoItem label={t('txCards.label.delegatesTo')}>
                <CopyableHash
                  value={authorization.address}
                  truncated={truncatedAddress(authorization.address)}
                  href={`/chain/${chainId}/contract/${authorization.address}`}
                />
              </InfoItem>
              <InfoItem label={t('txCards.label.chainId')}>
                {formatNumber(BigInt(authorization.chainId))}
              </InfoItem>
              <InfoItem label={t('txCards.label.nonce')}>
                {formatNumber(BigInt(authorization.nonce))}
              </InfoItem>
            </InfoGrid>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
