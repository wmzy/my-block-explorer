import { useState, useEffect } from 'react';
import type { Abi, Hex } from 'viem';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { monoStyle } from '@/components/ui/DataTable';

import { createRpcClient } from '@/util/realTimeData';
import { describeRevertData, extractRevertData, formatRevertDescription } from '@/util/txDecode';

import { replayCaveatStyle } from './styles';

type RevertState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'decoded'; reason: string; rawData: string }
  | { kind: 'unavailable' };

// Best-effort revert reason: replays the exact call against the node at the
// tx's block. Any failure (including nodes without archive state) degrades
// to an honest "unavailable" note — never a page error.
export function RevertReasonCard({
  chainId,
  txHash,
  toAddress,
  fromAddress,
  inputData,
  blockNumber,
  gasLimit,
  abi,
}: {
  chainId: number;
  txHash: string;
  toAddress: string;
  fromAddress: string;
  inputData: string | undefined;
  /** null while the transaction is pending — nothing to replay against. */
  blockNumber: string | null;
  gasLimit: string;
  abi: Abi | null;
}) {
  const [state, setState] = useState<RevertState>({ kind: 'idle' });

  useEffect(() => {
    // Nothing to replay against (plain transfers / contract creation), and
    // a pending transaction has no block state to replay at either.
    if (!toAddress || !inputData || inputData === '0x' || blockNumber === null) {
      setState({ kind: 'idle' });
      return;
    }

    let cancelled = false;
    setState({ kind: 'loading' });

    const replay = async () => {
      try {
        const client = await createRpcClient(chainId);
        await client.call({
          to: toAddress as Hex,
          data: inputData as Hex,
          account: fromAddress as Hex,
          blockNumber: BigInt(blockNumber),
          gas: BigInt(gasLimit),
        });
        // Resolved without reverting — nothing to report.
        if (!cancelled) setState({ kind: 'unavailable' });
      } catch (err) {
        if (cancelled) return;
        const data = extractRevertData(err);
        if (data !== null) {
          // Structured decode: Error(string)/Panic need no ABI; custom
          // errors decode when the called contract has a verified ABI —
          // rendering as ErrorName(args). Unknown payloads still show raw.
          const description = describeRevertData(data, abi ?? undefined);
          setState({
            kind: 'decoded',
            reason: description === null ? data : formatRevertDescription(description),
            rawData: data,
          });
        } else {
          setState({ kind: 'unavailable' });
        }
      }
    };

    void replay();
    return () => {
      cancelled = true;
    };
  }, [chainId, txHash, toAddress, fromAddress, inputData, blockNumber, gasLimit, abi]);

  if (state.kind === 'idle') return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Revert Reason (best effort)</CardTitle>
      </CardHeader>
      <CardContent>
        {state.kind === 'loading' && <p>Checking revert reason…</p>}
        {state.kind === 'decoded' && (
          // Raw payload stays one hover away — the decoded display never
          // replaces the verbatim bytes the node returned.
          <span className={monoStyle} title={state.rawData}>
            {state.reason}
          </span>
        )}
        {state.kind === 'unavailable' && (
          <p>
            Reason unavailable — replaying the call did not return a revert string. Replays of older
            transactions can fail on nodes without archive state.
          </p>
        )}
        {/* Always present once the card renders, in every state: eth_call at
            block N executes against end-of-block state, not the interim
            state right before this transaction ran, so an earlier tx in the
            same block can change the replay's outcome. */}
        <p className={replayCaveatStyle}>
          Replayed against end-of-block state — transactions earlier in the same block may alter the
          result.
        </p>
      </CardContent>
    </Card>
  );
}
