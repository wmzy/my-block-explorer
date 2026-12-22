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

export const tokenNotice = css`
  margin: 0 0 var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;

export const emptyPageCell = css`
  color: var(--haze-color-text-muted);
  text-align: center;
`;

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
