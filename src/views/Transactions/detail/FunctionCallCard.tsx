import type { Abi } from 'viem';

import { RawDataBlock } from '@/components/transactions/RawDataBlock';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { monoStyle } from '@/components/ui/DataTable';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';

import { ProtocolRouterChip } from '@/views/Transactions/methodColumn';

import type { SignatureOutcome } from '@/services/signatures';

import { decodeFunctionCall, formatCallArgs, selectorOf } from '@/util/txDecode';

import { ResolvedSignatureName } from './ResolvedSignatureName';

export function FunctionCallCard({
  chainId,
  inputData,
  toAddress,
  abi,
  resolvedFunction,
}: {
  chainId: number;
  inputData: string | undefined;
  toAddress: string | undefined;
  abi: Abi | null;
  resolvedFunction: SignatureOutcome | undefined;
}) {
  const hasInput = inputData !== undefined && inputData !== '' && inputData !== '0x';
  if (!hasInput || !toAddress) return null;

  const selector = selectorOf(inputData);
  const decoded = abi !== null ? decodeFunctionCall(inputData, abi) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Function Call</CardTitle>
      </CardHeader>
      <CardContent>
        <InfoGrid>
          <InfoItem label="Method">
            <ProtocolRouterChip chainId={chainId} toAddress={toAddress} />
            {selector !== null ? (
              <>
                <span className={monoStyle}>{selector}</span>
                {decoded === null && <ResolvedSignatureName outcome={resolvedFunction} />}
              </>
            ) : (
              <span className={monoStyle}>Unknown</span>
            )}
          </InfoItem>
          {decoded !== null && (
            <InfoItem label="Function">
              <span className={monoStyle}>
                {`${decoded.functionName}(${formatCallArgs(decoded.args)})`}
              </span>
            </InfoItem>
          )}
        </InfoGrid>
        <RawDataBlock title="Raw Input" data={inputData} />
      </CardContent>
    </Card>
  );
}
