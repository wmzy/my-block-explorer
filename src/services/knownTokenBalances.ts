import { parseAbi, type ContractFunctionParameters } from 'viem';

import { knownTokensForChain } from '@/config/knownTokens';
import { createRpcClient } from '@/util/realTimeData';
import { MULTICALL3_ADDRESS, readMulticallBigint } from '@/util/multicall';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';

const balanceOfAbi = parseAbi(['function balanceOf(address) view returns (uint256)']);

export type KnownTokenBalance = {
  address: string;
  balance: bigint;
};

type KnownTokenBalancesPage = {
  chainId: number;
  address: string;
  checked: number;
  balances: KnownTokenBalance[];
};

async function fetchKnownTokenBalances(
  chainId: number,
  address: string,
): Promise<KnownTokenBalancesPage | undefined> {
  if (!(chainId > 0) || address.trim().length === 0) return undefined;
  const tokens = knownTokensForChain(chainId);
  if (tokens.length === 0) return undefined;

  const owner = address.trim().toLowerCase();
  const contracts: ContractFunctionParameters[] = tokens.map(token => ({
    address: token.address,
    abi: balanceOfAbi,
    functionName: 'balanceOf',
    args: [owner],
  }));

  const client = await createRpcClient(chainId);
  const outcomes = await client.multicall({
    contracts,
    allowFailure: true,
    multicallAddress: MULTICALL3_ADDRESS,
  });

  const balances: KnownTokenBalance[] = [];
  tokens.forEach((token, index) => {
    const value = readMulticallBigint(outcomes[index]);
    if (value !== null) {
      balances.push({ address: token.address, balance: value });
    }
  });

  return { chainId, address: owner, checked: tokens.length, balances };
}

const knownTokenBalancesCache = createQueryCache<
  KnownTokenBalancesPage | undefined,
  [number, string]
>('known-token-balances');

const queryKnownTokenBalances = bindQueryFn(fetchKnownTokenBalances, knownTokenBalancesCache);

const useKnownTokenBalancesQuery = createQueryHook({
  queryFn: queryKnownTokenBalances,
});

export function useKnownTokenBalances(chainId: number, address: string) {
  return useKnownTokenBalancesQuery([chainId, address]);
}

export function filterNonZeroKnownTokenBalances(
  rows: readonly KnownTokenBalance[],
): KnownTokenBalance[] {
  return rows.filter(row => row.balance > 0n);
}

export function orderKnownTokenRows(
  rows: readonly KnownTokenBalance[],
  usdOf: (row: KnownTokenBalance) => number | null,
): KnownTokenBalance[] {
  const stamped = rows.map((row, index) => ({
    row,
    index,
    usd: usdOf(row),
  }));
  stamped.sort((a, b) => {
    const aPriced = a.usd !== null;
    const bPriced = b.usd !== null;
    if (aPriced && bPriced) return (b.usd as number) - (a.usd as number);
    if (aPriced !== bPriced) return aPriced ? -1 : 1;
    if (a.row.balance !== b.row.balance) {
      return a.row.balance > b.row.balance ? -1 : 1;
    }
    return a.index - b.index;
  });
  return stamped.map(entry => entry.row);
}

export const KNOWN_TOKEN_ROW_CAP = 8;

export function capKnownTokenRows(
  rows: readonly KnownTokenBalance[],
  cap: number = KNOWN_TOKEN_ROW_CAP,
): { shown: KnownTokenBalance[]; hidden: number } {
  const clamped = Math.max(0, Math.floor(cap));
  const shown = rows.slice(0, clamped);
  return { shown, hidden: Math.max(0, rows.length - shown.length) };
}
