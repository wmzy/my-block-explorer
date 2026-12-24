import { TypedLink } from '@native-router/react';

import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { linkStyle } from '@/components/ui/DataTable';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';

import { getChainSymbol, getNativeDecimals } from '@/config/chains';
import { t, tPlural, useLocale } from '@/i18n';

import type {
  DecodedUserOp,
  DecodedUserOperationEvent,
  UserOpEventResult,
  UserOpVersion,
} from '@/util/userOpDecode';
import { formatNumber, formatValue } from '@/util/format';

import { transferRowStyle, userOpCaveatStyle } from './styles';

type UserOpRow = {
  sender: string;
  nonce: bigint;
  paymaster: string | null;
  success: boolean | null;
  actualGasCost: bigint | null;
  actualGasUsed: bigint | null;
};

export function AccountAbstractionCard({
  chainId,
  version,
  events,
  decodedOps,
  results,
}: {
  chainId: number;
  version: UserOpVersion;
  events: DecodedUserOperationEvent[];
  decodedOps: DecodedUserOp[] | null;
  results: (UserOpEventResult | undefined)[];
}) {
  useLocale();
  const rows: UserOpRow[] =
    decodedOps !== null
      ? decodedOps.map((op, index) => {
          const result = results[index];
          return {
            sender: op.sender,
            nonce: op.nonce,
            paymaster: op.paymaster,
            success: result?.success ?? null,
            actualGasCost: result?.actualGasCost ?? null,
            actualGasUsed: result?.actualGasUsed ?? null,
          };
        })
      : events.map(event => ({
          sender: event.sender,
          nonce: event.nonce,
          paymaster: event.paymaster,
          success: event.success,
          actualGasCost: event.actualGasCost,
          actualGasUsed: event.actualGasUsed,
        }));

  const symbol = getChainSymbol(chainId);
  const nativeDecimals = getNativeDecimals(chainId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('txCards.aa.title')}</CardTitle>
        <CardDescription>
          {t('txCards.aa.meta', {
            count: rows.length,
            unit: tPlural('txCards.aa.opUnit', rows.length),
            version,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {decodedOps === null && (
          <p className={userOpCaveatStyle}>{t('txCards.aa.calldataNotDecodable')}</p>
        )}
        {rows.map((row, index) => (
          <div className={transferRowStyle} key={`${row.sender}-${row.nonce}-${index}`}>
            <InfoGrid>
              <InfoItem label={t('txCards.label.sender')}>
                <TypedLink to={`/chain/${chainId}/address/${row.sender}`} className={linkStyle}>
                  {row.sender}
                </TypedLink>
              </InfoItem>
              <InfoItem label={t('txCards.label.nonce')}>{formatNumber(row.nonce)}</InfoItem>
              <InfoItem label={t('txCards.label.paymaster')}>
                {row.paymaster !== null ? (
                  <TypedLink to={`/chain/${chainId}/address/${row.paymaster}`} className={linkStyle}>
                    {row.paymaster}
                  </TypedLink>
                ) : (
                  <span title={t('txCards.aa.noPaymasterTitle')}>—</span>
                )}
              </InfoItem>
              <InfoItem label={t('txCards.label.status')}>
                {row.success === null ? (
                  <span title={t('txCards.aa.noEventTitle')}>—</span>
                ) : row.success ? (
                  <Badge variant="success" size="sm">
                    {t('txCards.aa.success')}
                  </Badge>
                ) : (
                  <Badge variant="error" size="sm">
                    {t('txCards.aa.failed')}
                  </Badge>
                )}
              </InfoItem>
              <InfoItem label={t('txCards.label.actualGasCost')}>
                {row.actualGasCost !== null ? (
                  <span title={t('txCards.unit.weiTitle', { value: row.actualGasCost.toString() })}>
                    {formatValue(row.actualGasCost, symbol, nativeDecimals)}
                  </span>
                ) : (
                  '—'
                )}
              </InfoItem>
              <InfoItem label={t('txCards.label.actualGasUsed')}>
                {row.actualGasUsed !== null ? formatNumber(row.actualGasUsed) : '—'}
              </InfoItem>
            </InfoGrid>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
