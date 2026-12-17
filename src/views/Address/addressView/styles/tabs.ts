// Segmented recent-activity tabs in the activity card header.
import { css } from '@linaria/core';

// Segmented control replacing the card title: Transactions vs Token
// Transfers. The active state rides on aria-pressed so the control stays
// accessible and styled from one source of truth.
export const segmentedTabs = css`
  display: inline-flex;
  gap: var(--haze-space-1);
  padding: var(--haze-space-1);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  background: var(--haze-color-bg-subtle);

  /* Narrow screens: the tab strip gets its own horizontal scroll (labels
     stay one line — see tabButton's nowrap) instead of squeezing or
     pushing the Export/Refresh actions out of the card. Mirrors the
     Contract page's tab-strip affordance. */
  @media (max-width: 768px) {
    max-width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
`;

export const tabButton = css`
  border: none;
  background: transparent;
  padding: var(--haze-space-1) var(--haze-space-3);
  border-radius: var(--haze-radius-md);
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text-muted);
  cursor: pointer;
  /* Labels never wrap mid-word: the strip scrolls instead (see above). */
  white-space: nowrap;

  &:hover {
    color: var(--haze-color-text);
  }

  &[aria-pressed='true'] {
    background: var(--haze-color-bg);
    color: var(--haze-color-text);
    box-shadow: inset 0 0 0 1px var(--haze-color-border);
  }
`;
