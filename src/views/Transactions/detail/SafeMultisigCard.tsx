import { TypedLink } from '@native-router/react';

import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { linkStyle, monoStyle } from '@/components/ui/DataTable';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';

import { getChainSymbol, getNativeDecimals } from '@/config/chains';
import { t, tPlural, useLocale } from '@/i18n';

import type { SignatureOutcome } from '@/services/signatures';

import type { DecodedSafeExecTransaction } from '@/util/safeDecode';
import { formatValue } from '@/util/format';
import { selectorOf } from '@/util/txDecode';

import { ResolvedSignatureName } from './ResolvedSignatureName';
import { safeCaveatStyle } from './styles';

export function SafeMultisigCard({
  chainId,
  decoded,
  resolvedInner,
}: {
  chainId: number;
  decoded: DecodedSafeExecTransaction | null;
  resolvedInner: SignatureOutcome | undefined;
}) {
  useLocale();
  if (decoded === null) return null;

  const innerSelector = selectorOf(decoded.data);
  const nativeDecimals = getNativeDecimals(chainId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('txCards.safe.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <InfoGrid>
          <InfoItem label={t('txCards.label.innerCallTarget')}>
            <TypedLink to={`/chain/${chainId}/address/${decoded.to}`} className={linkStyle}>
              {decoded.to}
            </TypedLink>
          </InfoItem>
          <InfoItem label={t('txCards.label.innerValue')}>
            <span title={t('txCards.unit.weiTitle', { value: decoded.value.toString() })}>
              {formatValue(decoded.value, getChainSymbol(chainId), nativeDecimals)}
            </span>
          </InfoItem>
          <InfoItem label={t('txCards.label.operation')}>
            {decoded.operation === 'DELEGATECALL' ? (
              <Badge variant="warning" size="sm">
                DELEGATECALL
              </Badge>
            ) : (
              <Badge size="sm">CALL</Badge>
            )}
          </InfoItem>
          <InfoItem label={t('txCards.label.innerMethod')}>
            {innerSelector !== null ? (
              <>
                <span className={monoStyle}>{innerSelector}</span>
                <ResolvedSignatureName outcome={resolvedInner} />
              </>
            ) : (
              t('txCards.safe.noInnerMethod')
            )}
          </InfoItem>
          <InfoItem label={t('txCards.label.signatures')}>
            <span className={monoStyle} title={decoded.signatures}>
              {t('txCards.safe.signatureSummary', {
                count: decoded.approximateSignatureCount,
                unit: tPlural('txCards.safe.unit.signature', decoded.approximateSignatureCount),
                bytes: decoded.signatureByteLength,
              })}
            </span>
          </InfoItem>
        </InfoGrid>
        <p className={safeCaveatStyle}>{t('txCards.safe.caveat')}</p>
      </CardContent>
    </Card>
  );
}
