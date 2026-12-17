// Styles of the Overview card's rows: the nonce hint, the Label row
// (chip + inline editor) and the summary-stats strip.
import { css } from '@linaria/core';

// Low-key inline marker beside the nonce value: the RPC count is exact
// for outgoing transactions, but the discovered history below is
// heuristic — one click routes to the Transactions tab where the
// coverage banners live (the hint itself never restates them).
export const nonceHint = css`
  margin-left: var(--haze-space-1);
  padding: 0;
  border: none;
  background: transparent;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
  line-height: 1;
  cursor: pointer;

  &:hover {
    color: var(--haze-color-text);
  }
`;

// --- Address label: the user's personal annotation for this address ---

// Saved label chip: distinct from data rows on purpose — a label is an
// annotation, not chain truth, so it renders as a badge-like pill.
export const labelChip = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
  padding: 0 var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: 999px;
  background: var(--haze-color-bg-muted);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  max-width: 100%;
  overflow-wrap: anywhere;
`;

// Subtle edit affordance beside the chip (icon button).
export const labelEditButton = css`
  border: none;
  background: none;
  padding: 0 var(--haze-space-1);
  color: var(--haze-color-text-muted);
  cursor: pointer;
  font-size: var(--haze-text-sm);

  &:hover {
    color: var(--haze-color-text);
  }
`;

// Built-in provenance marker beside a seeded chip: quieter than the chip
// itself — the label reads as one unit, with the marker only explaining
// where it came from (and how to make it yours). Never shown for
// operator-authored labels.
export const labelBuiltinMark = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

// The "+ add label" affordance: quiet on purpose (an invitation, not a
// data row) but always visible — this is a single-user tool.
export const labelAddButton = css`
  border: none;
  background: none;
  padding: 0;
  color: var(--haze-color-text-muted);
  cursor: pointer;
  font-size: var(--haze-text-sm);
  text-decoration: underline dotted;

  &:hover {
    color: var(--haze-color-text);
  }
`;

// Inline editor: label input + optional note input + Save/Cancel (and
// Remove when overwriting an existing label). Stacks vertically inside the
// InfoItem value cell.
export const labelEditor = css`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--haze-space-2);
  width: 100%;

  @media (max-width: 768px) {
    align-items: stretch;
  }
`;

export const labelEditorRow = css`
  display: flex;
  gap: var(--haze-space-2);
  width: 100%;
`;

export const labelInput = css`
  flex: 1;
  min-width: 0;
`;

// Muted inline hint/error under the editor (403 guidance, network error).
export const labelHint = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  margin: 0;
  text-align: right;

  @media (max-width: 768px) {
    text-align: left;
  }
`;

// --- Overview summary stats (discovered set) ---

// Etherscan-density strip at the top of the Overview card: FIRST/LAST
// SEEN + TOTAL IN/OUT over the tx rows the Transactions tab discovered
// for the current window. Sits above the InfoGrid rows; the page-level
// CoverageBadge above the cards keeps the long coverage explanation, so
// this strip carries only the one-line discovered caveat below.
export const summaryStatsStyle = css`
  margin: 0 0 var(--haze-space-4);
  padding-bottom: var(--haze-space-4);
  border-bottom: 1px solid var(--haze-color-bg-muted);
`;

export const summaryStatsGrid = css`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--haze-space-3) var(--haze-space-4);

  /* 375px pass: four cells cannot share a phone row — stack 2×2 (the
     same breakpoint the InfoGrid rows and card headers stack at). */
  @media (max-width: 768px) {
    grid-template-columns: repeat(2, 1fr);
  }
`;

export const summaryStatsCell = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  min-width: 0;
`;

export const summaryStatsLabel = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  white-space: nowrap;
`;

export const summaryStatsValue = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  overflow-wrap: anywhere;
`;

// The discovered semantics, one line: the glyph is the CoverageBadge's
// color-independent 'discovered' mark (◍ ring) — the long explanation
// lives in the page badge's expandable detail, never duplicated here.
export const summaryStatsCaveat = css`
  margin: var(--haze-space-3) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;
