import { css } from '@linaria/core';

export const nav = css`
  background: var(--haze-color-bg);
  border-bottom: 1px solid var(--haze-color-border);
  box-shadow: var(--haze-shadow-sm);
  position: sticky;
  top: 0;
  z-index: 100;
`;

export const navInner = css`
  max-width: 1200px;
  margin: 0 auto;
  padding: var(--haze-space-2) var(--haze-space-5);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--haze-space-4);
  row-gap: var(--haze-space-1);

  @media (max-width: 768px) {
    padding: var(--haze-space-2) var(--haze-space-4);
    row-gap: var(--haze-space-2);
  }
`;

export const logoStyle = css`
  cursor: pointer;
  display: flex;
  align-items: center;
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
  transition:
    color var(--haze-duration-fast, 0.12s) var(--haze-ease, ease),
    background-color var(--haze-duration-fast, 0.12s) var(--haze-ease, ease);

  &:hover {
    color: var(--haze-color-primary);
    background: var(--haze-color-primary-subtle);
  }
`;

export const navLinkMuted = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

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

  @media (max-width: 768px) {
    flex-wrap: wrap;
    justify-content: flex-end;
    row-gap: var(--haze-space-2);
  }
`;
