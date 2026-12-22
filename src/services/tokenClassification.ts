type TokenOverviewReadsInput =
  | {
    name: string | null;
    symbol: string | null;
    decimals: number | null;
    totalSupply: bigint | null;
  }
  | undefined;

export type TokenClassification = {
  isErc20: boolean;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: bigint | null;
};

export function classifyTokenOverview(reads: TokenOverviewReadsInput): TokenClassification | null {
  if (reads === undefined) return null;
  if (reads.decimals !== null && reads.totalSupply !== null) {
    return { isErc20: true, ...reads };
  }
  if (
    reads.name !== null ||
    reads.symbol !== null ||
    reads.decimals !== null ||
    reads.totalSupply !== null
  ) {
    return { isErc20: false, ...reads };
  }
  return null;
}
