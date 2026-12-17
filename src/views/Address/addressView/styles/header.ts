// Header styles of the address page: the page title / ENS row / coverage
// badge under the page header, plus the card header rows (Token Overview
// and recent activity) and the classification badge in that header.
import { css } from '@linaria/core';

export const headerRow = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--haze-space-4);

  /* Narrow screens: the activity header (segmented tabs + Export CSV +
     Refresh) and the Token Overview title + classification badge never
     fit one ~340px row — wrap to stacked lines instead of overflowing
     the card (same breakpoint as the Contract page's tab header). */
  @media (max-width: 768px) {
    flex-wrap: wrap;
    gap: var(--haze-space-2);
  }
`;

// Page-level coverage badge row: sits under the page header (below the ENS
// row when present) — one aggregated honesty chip above the cards, with
// the per-source explanations expanding from its ⓘ affordance.
export const coverageBadgeRow = css`
  margin: 0 0 var(--haze-space-4);
`;

// ENS names carry no length ceiling, and the page title is one: without a
// break opportunity a long name pushes the whole page into horizontal
// scroll. `anywhere` only kicks in for names that actually overflow —
// normal titles (and "Address Details") are untouched.
export const addressHeaderStyle = css`
  & h1 {
    overflow-wrap: anywhere;
  }
`;

// ENS row under the page header: name badge + the full hex address, still
// visible and copyable (CopyableHash without truncation).
export const ensHeaderRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
  word-break: break-all;
  margin: calc(-1 * var(--haze-space-4)) 0 var(--haze-space-5);
`;

// Page title + header actions: the QR affordance sits right of the title,
// in the same header family as the back button above it. The title keeps
// its own margins (PageHeader), so the action only aligns to the top.
export const addressTitleRow = css`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--haze-space-3);
`;

// The classification badge in the Token Overview header: haze badges
// nowrap by default, and the honest long label ("Token (standard unknown
// — possibly ERC-721)") out-measures a phone row — on narrow screens the
// pill wraps its text instead of silently overflowing the card.
export const tokenBadgeStyle = css`
  @media (max-width: 768px) {
    & > span {
      white-space: normal;
    }
  }
`;
