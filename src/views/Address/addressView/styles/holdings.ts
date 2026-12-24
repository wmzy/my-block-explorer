import { css } from '@linaria/core';

export const holdingsRow = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--haze-space-1) var(--haze-space-2);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  margin-bottom: var(--haze-space-1);

  @media (max-width: 768px) {
    justify-content: flex-start;
  }
`;

export const holdingsHint = css`
  display: block;
  margin-bottom: var(--haze-space-2);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

export const holdingsMuted = css`
  color: var(--haze-color-text-muted);
`;

export const holdingsCaveat = css`
  margin: var(--haze-space-2) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

export const holdingsEstimateStyle = css`
  margin: var(--haze-space-3) 0 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
`;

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
