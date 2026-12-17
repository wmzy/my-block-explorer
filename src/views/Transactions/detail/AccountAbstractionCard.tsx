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

// One ERC-4337 operation flattened for rendering: identity fields from
// the calldata decode when it succeeded (or from the event otherwise),
// joined to the receipt's outcome. A null success/gas triple means no
// UserOperationEvent matched that op — stated, not fabricated.
type UserOpRow = {
  sender: string;
  nonce: bigint;
  paymaster: string | null;
  success: boolean | null;
  actualGasCost: bigint | null;
  actualGasUsed: bigint | null;
};

// ERC-4337 bundle card: renders only when the called contract is a known
// canonical EntryPoint AND the receipt carries at least one
// UserOperationEvent (a plain deposit to the EntryPoint has no ops and
// stays off the page). Rows prefer the decoded handleOps calldata joined
// to the event outcomes by sender+nonce; when the calldata did not decode
// (aggregated bundles, foreign shapes, truncated tails) the rows come
// from the events alone under an explicit provenance note. Both decoders
// are total — malformed input degrades to fewer/no rows, never an error.
export function AccountAbstractionCard({
  chainId,
  version,
  events,
  decodedOps,
  results,
}: {
  chainId: number;
  version: UserOpVersion;
  /** Every UserOperationEvent found in the receipt (both ABI variants). */
  events: DecodedUserOperationEvent[];
  /** null when the handleOps calldata did not decode. */
  decodedOps: DecodedUserOp[] | null;
  /** Event outcomes aligned index-for-index with decodedOps. */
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
                  // Exact wei rides the title, same contract as the Value row.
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
