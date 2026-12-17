// Token-holdings styles: the discovered-holdings rows of the Overview
// card, their hints / caveats / USD estimate, and the discovered-holder
// rows of the Token Overview card.
import { css } from '@linaria/core';

// Discovered-holdings section of the Overview card: each row is one
// aggregate NET value from the scanned transfers — an approximation, and
// the caveat under the list never lets it read as indexer truth.
export const holdingsRow = css`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--haze-space-1) var(--haze-space-2);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  margin-bottom: var(--haze-space-1);

  @media (max-width: 768px) {
    justify-content: flex-start;
  }
`;

// Not-scanned hint above the scan CTA (small, muted — an affordance, not
// a data row).
export const holdingsHint = css`
  display: block;
  margin-bottom: var(--haze-space-2);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

// Secondary on-chain-verification value (chain truth wins, but the
// discovered net stays visible alongside).
export const holdingsMuted = css`
  color: var(--haze-color-text-muted);
`;

// Completeness caveat: must render with every list — discovered transfers
// are a partial scan, never a claim of full holdings.
export const holdingsCaveat = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

// Estimated USD total line: sits between the holdings rows and the
// caveat — small, but a figure the reader may act on, so one step above
// the xs caveat text.
export const holdingsEstimateStyle = css`
  margin: var(--haze-space-3) 0 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
`;

// One discovered-holder row: participant address on the left, net balance
// on the right — the same mono/xs treatment as the holdings rows.
export const holderRow = css`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--haze-space-1) var(--haze-space-2);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  margin-bottom: var(--haze-space-1);

  @media (max-width: 768px) {
    justify-content: flex-start;
  }
`;
