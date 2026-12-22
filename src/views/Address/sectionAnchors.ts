export type AddressActivityTab = 'transactions' | 'transfers' | 'internal';

export type SectionAnchor = {
  readonly id: string;
  readonly label: string;
};

export type AddressSectionPresence = {
  readonly overview: boolean;
  readonly approvals: boolean;
  readonly tokenHoldings: boolean;
  readonly nftHoldings: boolean;
  readonly knownTokens: boolean;
};

export const OVERVIEW_ANCHOR_ID = 'address-overview';
export const TOKEN_HOLDINGS_ANCHOR_ID = 'address-token-holdings';
export const KNOWN_TOKENS_ANCHOR_ID = 'address-known-tokens';
export const NFT_HOLDINGS_ANCHOR_ID = 'address-nft-holdings';
export const APPROVALS_ANCHOR_ID = 'address-approvals';
export const ACTIVITY_ANCHOR_ID = 'address-activity';

const ACTIVITY_TAB_LABELS: Readonly<Record<AddressActivityTab, string>> = {
  transactions: 'Transactions',
  transfers: 'Token Transfers',
  internal: 'Internal Txns',
};

export function deriveAddressSectionAnchors(
  activityTab: AddressActivityTab,
  presence: AddressSectionPresence,
): SectionAnchor[] {
  const anchors: SectionAnchor[] = [];
  if (presence.overview) {
    anchors.push({ id: OVERVIEW_ANCHOR_ID, label: 'Overview' });
  }
  if (presence.tokenHoldings) {
    anchors.push({ id: TOKEN_HOLDINGS_ANCHOR_ID, label: 'Token Holdings' });
  }
  if (presence.knownTokens) {
    anchors.push({ id: KNOWN_TOKENS_ANCHOR_ID, label: 'Known Tokens' });
  }
  if (presence.nftHoldings) {
    anchors.push({ id: NFT_HOLDINGS_ANCHOR_ID, label: 'NFT Holdings' });
  }
  if (presence.approvals) {
    anchors.push({ id: APPROVALS_ANCHOR_ID, label: 'Approvals' });
  }
  anchors.push({ id: ACTIVITY_ANCHOR_ID, label: ACTIVITY_TAB_LABELS[activityTab] });
  return anchors.length <= 1 ? [] : anchors;
}
