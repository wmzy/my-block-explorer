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
import { TokenLogo } from '@/components/ui/TokenLogo';
import { holdingsMuted, holdingsRow } from '@/views/Address/addressView/styles/holdings';

function holdingRowContent(
  holding: TokenHolding,
  meta: TokenMeta | undefined,
  verifiedBalance: bigint | undefined,
): { text: ReactNode; title: string | undefined } {
  if (holding.kind === 'erc20') {
    const formatAmount = (amount: bigint): string =>
      formatRawUnits(amount, meta?.decimals, meta?.symbol);
    if (verifiedBalance === undefined) {
      return {
        text: formatAmount(holding.net),
        title: undefined,
      };
    }
    if (verifiedBalance !== holding.net) {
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
        const contracts: ContractFunctionParameters[] = [];
        for (const token of verifyTokens) {
          contracts.push({
            address: token as `0x${string}`,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [address],
          });
        }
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
            <TokenLogo chainId={chainId} address={holding.token} size={16} />
            <span>{text}</span>
          </TypedLink>
        );
      })}
    </>
  );
}
