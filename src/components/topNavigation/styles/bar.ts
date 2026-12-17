import { css } from '@linaria/core';

export const nav = css`
  background: var(--haze-color-bg);
  border-bottom: 1px solid var(--haze-color-border);
  box-shadow: var(--haze-shadow-sm);
  position: sticky;
  top: 0;
  z-index: 100;
`;

// Two rows, at every width: brand + search + right-hand controls share the
// primary row; the page links own a full-width second row. One row cannot
// hold all four groups inside the 1200px content column (ten links ≈ 680px,
// the chain selector 180px, the controls ≈ 420px, the brand 195px) — the
// single-row bar squeezed the search <input> down to a ~26px sliver and
// pushed the viewport 282px wide on phones.
//
// Wrapping stays on so the primary row degrades gracefully on medium
// screens (the controls drop to their own line rather than crushing the
// search box), and the links row wraps its buttons instead of overflowing.
export const navInner = css`
  max-width: 1200px;
  margin: 0 auto;
  padding: var(--haze-space-2) var(--haze-space-5);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--haze-space-4);
  row-gap: var(--haze-space-1);

  /* Narrow screens: every group owns a row; give the rows breathing room. */
  @media (max-width: 768px) {
    padding: var(--haze-space-2) var(--haze-space-4);
    row-gap: var(--haze-space-2);
  }
`;

export const logoStyle = css`
  cursor: pointer;
  display: flex;
  align-items: center;
  /* The brand must never be squeezed by the nav/search/chain controls:
     without this the flex row compresses it to ~70px and "My Block
     Explorer" wraps into three stacked lines. */
  flex-shrink: 0;
  white-space: nowrap;
  gap: var(--haze-space-2);
`;

export const logoText = css`
  font-size: var(--haze-text-lg);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  white-space: nowrap;
`;

// Page links: the chain's blocks/transactions/pending/broadcast lists, the
// contracts/tokens directories, the charts page, the tools hub and the
// admin pair. They own the bar's second row (a full-basis flex item always
// starts a fresh line) and wrap their buttons once they outgrow one line —
// the same 10 links used to overflow the viewport on phones.
export const navLinks = css`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--haze-space-1);
  flex-basis: 100%;
  min-width: 0;
`;

export const navLink = css`
  border: none;
  background: transparent;
  padding: var(--haze-space-2);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  cursor: pointer;
  border-radius: var(--haze-radius-md);
  /* Hover tints glide in/out instead of snapping (duration token zeroes
     itself under prefers-reduced-motion via the motion scope). */
  transition:
    color var(--haze-duration-fast, 0.12s) var(--haze-ease, ease),
    background-color var(--haze-duration-fast, 0.12s) var(--haze-ease, ease);

  &:hover {
    color: var(--haze-color-primary);
    background: var(--haze-color-primary-subtle);
  }
`;

// Admin-group variant of the page-link button: one size step smaller and
// muted, so the trailing SQL console reads as a secondary admin escape
// rather than a peer destination.
export const navLinkMuted = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

// Vertical rule separating the admin group from the page links. Purely
// decorative (aria-hidden at the call site); collapsed on the wrapped
// mobile nav, where a rule between wrapping rows reads as noise.
export const navDivider = css`
  width: 1px;
  align-self: stretch;
  margin: var(--haze-space-1) var(--haze-space-2);
  background: var(--haze-color-border);

  @media (max-width: 768px) {
    display: none;
  }
`;

export const rightControls = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);

  /* Narrow screens: the group (palette + theme + RPC + 180px chain button
     + version chip) is wider than the viewport — wrap it internally and
     right-align the rows under the search box. */
  @media (max-width: 768px) {
    flex-wrap: wrap;
    justify-content: flex-end;
    row-gap: var(--haze-space-2);
  }
`;
