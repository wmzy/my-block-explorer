import { css } from '@linaria/core';

// --- In-page section anchor chips (sticky row under the page header) ---

// Sticky offset math follows the top navigation's live height, published
// as --app-nav-height on <html> by TopNavigation (the bar wraps across
// breakpoints and grows with an inline search notice, so a fixed number
// would drift). The row itself is ~44px: jumped-to sections keep the
// bar + row + ~12px of breathing room via scroll-margin. The 93px
// fallback is the two-row desktop bar (used before the first measure and
// in environments without ResizeObserver).
export const anchorTarget = css`
  scroll-margin-top: calc(var(--app-nav-height, 93px) + 56px);
`;

// The sticky chip row itself. The page background (--haze-color-bg on the
// themed root) masks the content scrolling beneath the stuck row.
// Hidden below the nav's 768px wrap breakpoint: there the bar stacks into
// four rows (≈255px on a 375px phone) and a second sticky row would leave
// too little of the viewport for content — a deterministic hide, not a
// measured guess.
export const anchorNavRow = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--haze-space-2);
  position: sticky;
  top: var(--app-nav-height, 93px);
  z-index: 90;
  background: var(--haze-color-bg);
  padding: var(--haze-space-2) 0;
  margin: 0 0 var(--haze-space-4);

  @media (max-width: 767px) {
    display: none;
  }
`;

// One anchor chip: a real <a href="#…"> (focusable, Enter-activated),
// pill-shaped like the section family it navigates within.
export const anchorChip = css`
  display: inline-flex;
  align-items: center;
  padding: var(--haze-space-1) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-full, 999px);
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text-muted);
  text-decoration: none;
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-semibold);
  white-space: nowrap;

  &:hover {
    color: var(--haze-color-text);
    border-color: var(--haze-color-primary);
    text-decoration: none;
  }
`;

// Anchor wrapper for one row INSIDE the Overview InfoGrid: the wrapped
// InfoItem is always :last-child of this wrapper, so its own bottom
// border switches off — the wrapper draws the identical separator in its
// place and the grid keeps its exact row rhythm. Renders only when the
// section itself renders (the page's presence mirrors), so the id always
// resolves to real content.
export const anchorGridRow = css`
  border-bottom: 1px solid var(--haze-color-bg-muted);
  scroll-margin-top: calc(var(--app-nav-height, 93px) + 56px);
`;
