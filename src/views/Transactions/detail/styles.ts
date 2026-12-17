import { css } from '@linaria/core';

// Linaria class constants of the transaction detail page and its cards.

// Event logs, the resolved-signature chips, and the stack that spaces the
// page's cards.

export const logRawStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  word-break: break-all;
  white-space: pre-wrap;
  margin: var(--haze-space-2) 0 0;
`;

// The detail page stacks its main info card and the optional function-call /
// revert-reason / event-logs cards with uniform vertical rhythm.
export const stackStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-5);
`;

export const logEntryStyle = css`
  padding-bottom: var(--haze-space-4);
  border-bottom: 1px solid var(--haze-color-border);

  &:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
`;

export const logHeaderStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  font-size: var(--haze-text-xs);
`;

// External signature-lookup affordance for an undecoded topic0: the same ↗
// marker ExternalLinks uses, scaled to sit inside the raw hex block.
export const topicLinkArrowStyle = css`
  font-size: 10px;
  opacity: 0.5;
  margin-left: var(--haze-space-1);
`;

// Muted provenance chip for a signature resolved through the openchain
// database: names the source so a database-derived name is never mistaken
// for ABI-decoded truth (which renders in its own row without a chip).
export const sourceChipStyle = css`
  display: inline-block;
  margin-left: var(--haze-space-2);
  padding: 0 var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  font-size: var(--haze-text-xs);
  line-height: 18px;
  color: var(--haze-color-text-muted);
  vertical-align: middle;
  white-space: nowrap;
`;

// The "+N more" suffix for a selector with multiple openchain candidates:
// muted so the most-popular signature stays the visual anchor.
export const moreCandidatesStyle = css`
  color: var(--haze-color-text-muted);
  margin-left: var(--haze-space-1);
`;

// Small print under the revert-replay, Safe and ERC-4337 cards.

// Persistent small print under the revert replay result, at the same visual
// level as the best-effort copy: the replay's known semantic limit.
export const replayCaveatStyle = css`
  margin: var(--haze-space-2) 0 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

// Muted small print under the Safe decode rows: the two honesty limits of
// the card — detection is selector-based only, and the signature count is
// an estimate because non-ECDSA entries are not 65-byte packed.
export const safeCaveatStyle = css`
  margin: var(--haze-space-2) 0 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

// Muted small print over the event-only rows of the ERC-4337 card: the
// honesty note for a bundle whose calldata did not decode — every row
// below is event-derived, not taken from the submitted ops.
export const userOpCaveatStyle = css`
  margin: 0 0 var(--haze-space-4);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

// Transaction-not-found card.

// The not-found card's cause list: relaxed spacing, one cause per line.
export const notFoundListStyle = css`
  margin: 12px 0 0;
  padding-left: 20px;
  display: grid;
  gap: 8px;
  color: var(--haze-color-text);
`;

// Inline link-look button for the not-found card's recovery paths: real
// <button> semantics (focus, Enter activation) without native button chrome
// inside running prose.
export const notFoundActionButtonStyle = css`
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-family: var(--haze-font-mono);
  color: var(--haze-color-primary);
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

// Page frame: header row, value hints, blob rows, confirmations.

// Muted "≈ <native figure>" beside a non-native Value row: the human-
// readable amount stays one glance away when the row shows raw units.
export const approxHintStyle = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

// EIP-4844 value-cell stack (raw-data preview pattern): the count as the
// one-glance figure, then one versioned hash per line in the value
// column's mono/break-all voice. A full Collapsible would overweight a
// right-aligned value cell; real blob txs carry at most a handful of
// hashes, so the list stays short.
export const blobHashListStyle = css`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--haze-space-1);

  /* Mirrors the InfoItem value cell's own narrow-screen flip. */
  @media (max-width: 768px) {
    align-items: flex-start;
  }
`;

// Muted honesty note under the Blobscan link: names the destination as an
// external site and states why the link is needed at all — the explorer's
// RPC serves only the versioned hashes, never the blob payloads.
export const blobSidecarNoteStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

// Page header + cross-verification links on one row; wraps under the
// header on narrow screens instead of overflowing.
export const headerLinksRow = css`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: var(--haze-space-3);
`;

// The Confirmations row value: the count and, when the chain reports
// finality heads, the Safe/Finalized badge on one baseline.
export const confirmationsRowStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

// Rows shared by the token-transfer, ERC-4337 and EIP-7702 cards.

// One token-movement row of the Token Transfers card: standard head of
// badge + From → To, then the human-readable amount once metadata lands.
export const transferRowStyle = css`
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--haze-space-1) var(--haze-space-3);
  padding-bottom: var(--haze-space-4);
  border-bottom: 1px solid var(--haze-color-border);

  &:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
`;

export const transferArrowStyle = css`
  color: var(--haze-color-text-muted);
`;

// The "For …" amount rides the mono font like every other numeric on the
// page; a pending-metadata amount shows the raw base units instead.
export const transferAmountStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  word-break: break-all;
`;

export const transferMetaStyle = css`
  width: 100%;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;
