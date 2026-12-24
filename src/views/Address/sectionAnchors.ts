import { t } from '@/i18n';
import type { MessageKey } from '@/i18n/catalog/en';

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

const ACTIVITY_TAB_LABEL_KEYS: Readonly<Record<AddressActivityTab, MessageKey>> = {
  transactions: 'address.tab.transactions',
  transfers: 'address.tab.transfers',
  internal: 'address.tab.internal',
};

export function deriveAddressSectionAnchors(
  activityTab: AddressActivityTab,
  presence: AddressSectionPresence,
): SectionAnchor[] {
  const anchors: SectionAnchor[] = [];
  if (presence.overview) {
    anchors.push({ id: OVERVIEW_ANCHOR_ID, label: t('address.section.overview') });
  }
  if (presence.tokenHoldings) {
    anchors.push({ id: TOKEN_HOLDINGS_ANCHOR_ID, label: t('address.section.tokenHoldings') });
  }
  if (presence.knownTokens) {
    anchors.push({ id: KNOWN_TOKENS_ANCHOR_ID, label: t('address.section.knownTokens') });
  }
  if (presence.nftHoldings) {
    anchors.push({ id: NFT_HOLDINGS_ANCHOR_ID, label: t('address.section.nftHoldings') });
  }
  if (presence.approvals) {
    anchors.push({ id: APPROVALS_ANCHOR_ID, label: t('address.section.approvals') });
  }
  anchors.push({ id: ACTIVITY_ANCHOR_ID, label: t(ACTIVITY_TAB_LABEL_KEYS[activityTab]) });
  return anchors.length <= 1 ? [] : anchors;
}
