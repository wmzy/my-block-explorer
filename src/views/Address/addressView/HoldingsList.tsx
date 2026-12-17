import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { erc20Abi } from 'viem';
import type { ContractFunctionParameters } from 'viem';
import type { TokenHolding } from '@/views/Address/holdings';
import type { TokenMeta } from '@/views/Address/TokenTransfers';
import { createRpcClient } from '@/util/realTimeData';
import { formatBigInt, formatRawUnits } from '@/util/format';
import { MULTICALL3_ADDRESS, readMulticallBigint } from '@/util/multicall';
import { linkStyle } from '@/components/ui/DataTable';
import { holdingsMuted, holdingsRow } from '@/views/Address/addressView/styles/holdings';

// Per-kind label of one holding row. The verified branch only applies to
// ERC-20 rows (the only standard the on-chain balanceOf batch checks);
// erc721/erc1155/unclassified rows render the discovered aggregate.
function holdingRowContent(
  holding: TokenHolding,
  meta: TokenMeta | undefined,
  verifiedBalance: bigint | undefined,
): { text: ReactNode; title: string | undefined } {
  if (holding.kind === 'erc20') {
    // classifyShared only returns 'erc20' when decimals resolved, so the
    // formatted amount is normally available; the raw net string is the
    // honest fallback for an incomplete metadata record (never a guessed
    // 18-decimal formatting).
    const formatAmount = (amount: bigint): string =>
      formatRawUnits(amount, meta?.decimals, meta?.symbol);
    if (verifiedBalance === undefined) {
      return {
        text: formatAmount(holding.net),
        title: undefined,
      };
    }
    if (verifiedBalance !== holding.net) {
      // Chain truth is primary; the discovered net stays visible next to
      // it (muted) — the scan-derived value is never dropped.
      return {
        text: (
          <>
            On-chain {formatAmount(verifiedBalance)}{' '}
            <span className={holdingsMuted}>discovered {formatAmount(holding.net)}</span>
          </>
        ),
        title: undefined,
      };
    }
    return {
      text: `${formatAmount(holding.net)} (on-chain verified)`,
      title: undefined,
    };
  }
  if (holding.kind === 'erc721') {
    return {
      text: `${holding.heldIds.length} id(s)`,
      // Every counted id, comma-joined — the row itself only reports the
      // count.
      title: holding.heldIds.join(', '),
    };
  }
  if (holding.kind === 'erc1155') {
    return {
      text: `ID ${holding.tokenId} × ${formatBigInt(holding.net)}`,
      title: undefined,
    };
  }
  return {
    text: `${formatBigInt(holding.net)} (standard unresolved)`,
    title: undefined,
  };
}

// Discovered-holdings list for the Overview card. Renders one contract
// link per holding and, for the top ERC-20 holdings (already sorted by
// transfer count), verifies balances against the chain through one
// Multicall3 batch. Only successful slots that decode to a bigint are
// recorded; a transport-level failure records nothing — a verified
// balance is never invented.
export function HoldingsList({
  chainId,
  address,
  holdings,
  metas,
}: {
  chainId: number;
  address: string;
  holdings: TokenHolding[];
  metas: Record<string, TokenMeta | undefined>;
}) {
  // The first five ERC-20 tokens (the aggregator sorts by transfer count,
  // so these are the most active ones). Memoized on `holdings` so the
  // verification effect can depend on the array itself.
  const verifyTokens = useMemo(
    () =>
      holdings
        .filter(holding => holding.kind === 'erc20')
        .slice(0, 5)
        .map(holding => holding.token),
    [holdings],
  );
  const [verifiedBalances, setVerifiedBalances] = useState<Record<string, bigint>>({});
  useEffect(() => {
    if (verifyTokens.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const client = await createRpcClient(chainId);
        // Typed like services/tokenMetadata.ts (the same client): the
        // untyped client cannot infer per-contract return types, so the
        // outcomes are narrowed defensively below.
        const contracts: ContractFunctionParameters[] = [];
        for (const token of verifyTokens) {
          contracts.push({
            address: token as `0x${string}`,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [address],
          });
        }
        // The viem client built by util/realTimeData is not tied to one
        // chain type, so the multicall address (the canonical
        // MULTICALL3_ADDRESS import) cannot be inferred from chain
        // config — it is passed explicitly.
        const outcomes = await client.multicall({
          contracts,
          allowFailure: true,
          multicallAddress: MULTICALL3_ADDRESS,
        });
        if (cancelled) return;
        const balances: Record<string, bigint> = {};
        verifyTokens.forEach((token, index) => {
          const balance = readMulticallBigint(outcomes[index]);
          if (balance !== null) {
            balances[token.toLowerCase()] = balance;
          }
        });
        setVerifiedBalances(balances);
      } catch {
        // No verification is claimed for any token — the rows stay on
        // the discovered values.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [verifyTokens, chainId, address]);

  return (
    <>
      {holdings.map(holding => {
        const { text, title } = holdingRowContent(
          holding,
          metas[holding.token.toLowerCase()],
          holding.kind === 'erc20' ? verifiedBalances[holding.token.toLowerCase()] : undefined,
        );
        return (
          <TypedLink
            key={`${holding.kind}:${holding.token.toLowerCase()}:${holding.kind === 'erc1155' ? holding.tokenId : ''}`}
            to={`/chain/${chainId}/contract/${holding.token}`}
            className={cx(holdingsRow, linkStyle)}
            title={title}
          >
            {text}
          </TypedLink>
        );
      })}
    </>
  );
}
