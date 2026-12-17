import { CopyableHash } from '@/components/ui/CopyableHash';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';

import { truncatedAddress } from '@/views/Transactions/methodColumn';

import type { RpcTxAuthorization } from '@/util/blockRpcData';
import { formatNumber } from '@/util/format';

import { transferRowStyle } from './styles';

// EIP-7702 delegation list: each authorization lets the signing EOA (the
// authority) run the delegate contract's code. The authority is only known
// when the node surfaces it (receipts do, some tx objects do not) — an
// absent authority is stated, not guessed from the signature.
export function AuthorizationsCard({
  chainId,
  authorizations,
}: {
  chainId: number;
  authorizations: RpcTxAuthorization[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>EIP-7702 Authorizations</CardTitle>
      </CardHeader>
      <CardContent>
        {authorizations.map((authorization, index) => (
          <div
            className={transferRowStyle}
            key={`${authorization.address}-${authorization.nonce}-${index}`}
          >
            <InfoGrid>
              {authorization.authority ? (
                <InfoItem label="Authority">
                  <CopyableHash
                    value={authorization.authority}
                    truncated={truncatedAddress(authorization.authority)}
                    href={`/chain/${chainId}/address/${authorization.authority}`}
                  />
                </InfoItem>
              ) : (
                <InfoItem label="Authority">
                  <span title="This node did not report the signing EOA">Not reported by node</span>
                </InfoItem>
              )}
              <InfoItem label="Delegates To">
                <CopyableHash
                  value={authorization.address}
                  truncated={truncatedAddress(authorization.address)}
                  href={`/chain/${chainId}/contract/${authorization.address}`}
                />
              </InfoItem>
              <InfoItem label="Chain ID">{formatNumber(BigInt(authorization.chainId))}</InfoItem>
              <InfoItem label="Nonce">{formatNumber(BigInt(authorization.nonce))}</InfoItem>
            </InfoGrid>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
