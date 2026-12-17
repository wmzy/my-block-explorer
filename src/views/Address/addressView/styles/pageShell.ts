// Page-level wrappers and notices of the address page (outside any card).
import { css } from '@linaria/core';

export const errorSecondary = css`
  margin: 0 0 var(--haze-space-5);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

// Inline backend-offline attribution above the Overview card: scoped to
// the indexed fields the card would otherwise silently omit. Deliberately
// not another BackendOfflineState — the global connection banner already
// owns the recovery path; this only explains the missing data.
export const offlineNotice = css`
  margin: 0 0 var(--haze-space-4);
`;

// Token Overview card: only contracts whose token probes answered render
// it; it sits between the Overview card and the activity card.
export const tokenOverviewCard = css`
  margin-top: var(--haze-space-5);
`;
