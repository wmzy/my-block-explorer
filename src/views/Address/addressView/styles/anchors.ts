import { css } from '@linaria/core';

export const anchorTarget = css`
  scroll-margin-top: calc(var(--app-nav-height, 93px) + 56px);
`;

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

export const anchorGridRow = css`
  border-bottom: 1px solid var(--haze-color-bg-muted);
  scroll-margin-top: calc(var(--app-nav-height, 93px) + 56px);
`;
