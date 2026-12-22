import { TypedLink } from '@native-router/react';

import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { linkStyle, monoStyle } from '@/components/ui/DataTable';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';

import { getChainSymbol, getNativeDecimals } from '@/config/chains';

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
  if (decoded === null) return null;

  const innerSelector = selectorOf(decoded.data);
  const nativeDecimals = getNativeDecimals(chainId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Safe-style Multisig (execTransaction)</CardTitle>
      </CardHeader>
      <CardContent>
        <InfoGrid>
          <InfoItem label="Inner Call Target">
            <TypedLink to={`/chain/${chainId}/address/${decoded.to}`} className={linkStyle}>
              {decoded.to}
            </TypedLink>
          </InfoItem>
          <InfoItem label="Inner Value">
            <span title={`${decoded.value} wei`}>
              {formatValue(decoded.value, getChainSymbol(chainId), nativeDecimals)}
            </span>
          </InfoItem>
          <InfoItem label="Operation">
            {decoded.operation === 'DELEGATECALL' ? (
              <Badge variant="warning" size="sm">
                DELEGATECALL
              </Badge>
            ) : (
              <Badge size="sm">CALL</Badge>
            )}
          </InfoItem>
          <InfoItem label="Inner Method">
            {innerSelector !== null ? (
              <>
                <span className={monoStyle}>{innerSelector}</span>
                <ResolvedSignatureName outcome={resolvedInner} />
              </>
            ) : (
              'None (native transfer)'
            )}
          </InfoItem>
          <InfoItem label="Signatures">
            <span className={monoStyle} title={decoded.signatures}>
              {`≈${decoded.approximateSignatureCount} ${
                decoded.approximateSignatureCount === 1 ? 'signature' : 'signatures'
              } (${decoded.signatureByteLength} bytes)`}
            </span>
          </InfoItem>
        </InfoGrid>
        <p className={safeCaveatStyle}>
          Detected from the 0x6a761202 calldata selector and ABI shape — this does not verify the
          target contract is a Gnosis Safe. The signature count is an estimate: approved-hash and
          contract signatures are not packed as 65-byte ECDSA entries.
        </p>
      </CardContent>
    </Card>
  );
}
