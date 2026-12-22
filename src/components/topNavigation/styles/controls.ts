import { css } from '@linaria/core';

export const themeToggle = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  flex-shrink: 0;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  cursor: pointer;
  color: var(--haze-color-text-secondary);

  &:hover {
    border-color: var(--haze-color-border-hover);
    color: var(--haze-color-text);
  }
`;

export const themeToggleIcon = css`
  width: 16px;
  height: 16px;
  display: block;
`;

export const paletteTrigger = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 40px;
  height: 40px;
  padding: 0 var(--haze-space-2);
  flex-shrink: 0;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  cursor: pointer;
  color: var(--haze-color-text-secondary);
  font-weight: var(--haze-weight-medium);
  letter-spacing: 0.02em;
  white-space: nowrap;

  &:hover {
    border-color: var(--haze-color-border-hover);
    color: var(--haze-color-text);
  }

  @media (max-width: 767px) {
    display: none;
  }
`;

export const paletteTriggerKey = css`
  line-height: 1;
  display: block;
`;

export const versionChip = css`
  color: var(--haze-color-text-muted);
  white-space: nowrap;
  cursor: help;
`;
