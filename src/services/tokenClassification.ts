// Token classification for one contract's Multicall3 probe (name/symbol/
// decimals/totalSupply). Lives in services/ because both the address/token
// VIEWS and services/tokenDirectory consume it — the previous home under
// views/Address made a service import a view module (layering inversion).
//
// Honest by construction: "ERC-20" is claimed only when decimals() AND
// totalSupply() both responded; any other responding probe reads as a token
// of unknown standard; a contract where nothing responded is not a token
// (null — the caller renders nothing).
export type TokenOverviewReadsInput =
  | {
    name: string | null;
    symbol: string | null;
    decimals: number | null;
    totalSupply: bigint | null;
  }
  | undefined;

/** Classified token-ness of the contract; fields stay exactly as read. */
export type TokenClassification = {
  /** True only when decimals AND totalSupply both responded. */
  isErc20: boolean;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: bigint | null;
};

/**
 * Classify one contract's token reads. Returns null when the reads are
 * unsettled (still loading or transport-level failure) or when no probe
 * responded — a plain contract, rendered as nothing, never as an error.
 */
export function classifyTokenOverview(reads: TokenOverviewReadsInput): TokenClassification | null {
  if (reads === undefined) return null;
  if (reads.decimals !== null && reads.totalSupply !== null) {
    return { isErc20: true, ...reads };
  }
  // Some probe responded but decimals+totalSupply did not BOTH respond:
  // a token whose standard is unproven (the classic shape is name/symbol
  // responding while decimals() reverts — an ERC-721). Individual lines
  // stay visible exactly when their probe responded.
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
