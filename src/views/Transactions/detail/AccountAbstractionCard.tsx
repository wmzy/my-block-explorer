import { TypedLink } from '@native-router/react';

import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { linkStyle } from '@/components/ui/DataTable';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';

import { getChainSymbol, getNativeDecimals } from '@/config/chains';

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
        <CardTitle>Account Abstraction (ERC-4337)</CardTitle>
        <CardDescription>
          {`${rows.length} ${rows.length === 1 ? 'UserOperation' : 'UserOperations'} · EntryPoint ${version}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {decodedOps === null && (
          <p className={userOpCaveatStyle}>
            calldata not decodable — fields below from UserOperationEvent
          </p>
        )}
        {rows.map((row, index) => (
          <div className={transferRowStyle} key={`${row.sender}-${row.nonce}-${index}`}>
            <InfoGrid>
              <InfoItem label="Sender">
                <TypedLink to={`/chain/${chainId}/address/${row.sender}`} className={linkStyle}>
                  {row.sender}
                </TypedLink>
              </InfoItem>
              <InfoItem label="Nonce">{formatNumber(row.nonce)}</InfoItem>
              <InfoItem label="Paymaster">
                {row.paymaster !== null ? (
                  <TypedLink
                    to={`/chain/${chainId}/address/${row.paymaster}`}
                    className={linkStyle}
                  >
                    {row.paymaster}
                  </TypedLink>
                ) : (
                  <span title="No paymaster — the account paid its own gas">—</span>
                )}
              </InfoItem>
              <InfoItem label="Status">
                {row.success === null ? (
                  <span title="No UserOperationEvent matched this operation">—</span>
                ) : row.success ? (
                  <Badge variant="success" size="sm">
                    ✓ Success
                  </Badge>
                ) : (
                  <Badge variant="error" size="sm">
                    ✗ Failed
                  </Badge>
                )}
              </InfoItem>
              <InfoItem label="Actual Gas Cost">
                {row.actualGasCost !== null ? (
                  <span title={`${row.actualGasCost} wei`}>
                    {formatValue(row.actualGasCost, symbol, nativeDecimals)}
                  </span>
                ) : (
                  '—'
                )}
              </InfoItem>
              <InfoItem label="Actual Gas Used">
                {row.actualGasUsed !== null ? formatNumber(row.actualGasUsed) : '—'}
              </InfoItem>
            </InfoGrid>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
