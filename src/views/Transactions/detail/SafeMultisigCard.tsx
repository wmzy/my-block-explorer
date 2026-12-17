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

// Safe-style multisig decode of an execTransaction payload: the INNER call
// (target link, forwarded value, operation badge, inner selector) plus the
// signature-blob summary. Detection is purely selector+shape based on the
// calldata — the caveat states that explicitly, so the card never implies
// the target contract was verified to be a Gnosis Safe. The inner method
// name reuses the page's openchain lookup (ResolvedSignatureName) — the
// ABI-decode path cannot apply because the verified ABI belongs to the
// Safe, not the inner target.
export function SafeMultisigCard({
  chainId,
  decoded,
  resolvedInner,
}: {
  chainId: number;
  /** null when the calldata is not an execTransaction payload — card hidden. */
  decoded: DecodedSafeExecTransaction | null;
  /** Openchain outcome for the inner call's selector; undefined while loading. */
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
            {/* Exact wei rides the title, same contract as the Value row. */}
            <span title={`${decoded.value} wei`}>
              {formatValue(decoded.value, getChainSymbol(chainId), nativeDecimals)}
            </span>
          </InfoItem>
          <InfoItem label="Operation">
            {/* DELEGATECALL replaces the target's code context — the
                warning tone marks the escalated trust it implies. */}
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
            {/* Full blob stays one hover away behind the summary. */}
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
