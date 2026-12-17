// Recent-activity card styles: the card itself, the tx tab's notices,
// banners and export affordance, and the transaction table cells.
import { css } from '@linaria/core';

export const bannerLinks = css`
  margin: var(--haze-space-2) 0 var(--haze-space-3);
`;

export const transactionsCard = css`
  margin-top: var(--haze-space-5);
`;

export const valueCell = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
`;

// Persistent indexing-scope notice under the tx card header: token
// transfers and internal txs are outside the heuristic's reach at every
// coverage level, so it renders unconditionally.
export const tokenNotice = css`
  margin: 0 0 var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

// Beyond-data page row (total > 0 but this page slid past the data —
// e.g. a widened search shrank the discovered set).
export const emptyPageCell = css`
  color: var(--haze-color-text-muted);
  text-align: center;
`;

// Export CSV affordance in the tx tab toolbar: an ANCHOR (the backend's
// Content-Disposition drives the file save), visually a sibling of the
// Refresh button. Disabled keeps it visible with a title reason — the
// export always mirrors what the list shows, never a mystery download.
export const exportCsvLink = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
  padding: var(--haze-space-1) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm, 6px);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  text-decoration: none;
  white-space: nowrap;

  &:hover {
    background: var(--haze-color-bg-muted);
  }
`;

export const exportCsvLinkDisabled = css`
  opacity: 0.5;
  pointer-events: none;
`;
