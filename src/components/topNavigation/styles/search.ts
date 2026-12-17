import { css } from '@linaria/core';

export const searchArea = css`
  /* Primary row's flexible member: takes whatever the brand and the
     controls leave over, but never collapses below a usable width (the old
     single-row bar left it 112px, 26px of which was the input itself). */
  flex: 1 1 auto;
  min-width: 240px;
  max-width: 640px;
  position: relative;

  /* Narrow screens: the search box owns a full row of the wrapped bar. */
  @media (max-width: 768px) {
    flex: 1 1 100%;
    max-width: none;
  }
`;

export const searchRow = css`
  display: flex;
  gap: var(--haze-space-2);

  /* The haze Input renders a bare <input>, whose intrinsic (20-character)
     width otherwise wins: let it fill the row instead. */
  input {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* Narrow screens: grow both the input and the search Button to the 44px
     touch target. */
  @media (max-width: 768px) {
    input {
      min-height: 44px;
    }

    button {
      min-height: 44px;
    }
  }
`;

export const searchNoticeBox = css`
  margin-top: var(--haze-space-2);
  padding: var(--haze-space-2) var(--haze-space-3);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--haze-space-2);
`;

export const searchNoticeLink = css`
  border: none;
  background: transparent;
  color: var(--haze-color-primary);
  cursor: pointer;
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-medium);
  padding: 0;
  text-decoration: underline;
  font-family: var(--haze-font-sans);
  flex-shrink: 0;

  &:hover {
    text-decoration: none;
  }
`;

// Right-hand action group of the notice box: primary action first,
// alternates (ENS destination on the viewing chain) to its right.
export const searchNoticeActions = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-shrink: 0;
`;

// Search history styles
export const historyDropdown = css`
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  margin-top: var(--haze-space-1);
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  box-shadow: var(--haze-shadow-lg);
  z-index: 1000;
  max-height: 360px;
  overflow-y: auto;
`;

export const historyHeader = css`
  padding: var(--haze-space-2) var(--haze-space-3);
  font-size: 11px;
  color: var(--haze-color-text-muted);
  font-weight: var(--haze-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  border-bottom: 1px solid var(--haze-color-bg-muted);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--haze-space-2);
`;

export const historyClearButton = css`
  border: none;
  background: transparent;
  color: var(--haze-color-primary);
  cursor: pointer;
  font-size: 11px;
  font-weight: var(--haze-weight-medium);
  padding: 0;
  text-decoration: underline;
  font-family: var(--haze-font-sans);
  text-transform: none;
  letter-spacing: normal;
  flex-shrink: 0;

  &:hover {
    text-decoration: none;
  }
`;

export const historyItem = css`
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid var(--haze-color-bg-subtle);

  &:last-child {
    border-bottom: none;
  }
`;

export const historyEntryButton = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex: 1;
  min-width: 0;
  padding: var(--haze-space-2) var(--haze-space-3);
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text);
  text-align: left;
  font-family: var(--haze-font-sans);

  &:hover {
    background: var(--haze-color-bg-muted);
  }
`;

export const historyRemoveButton = css`
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--haze-color-text-muted);
  padding: 0 var(--haze-space-3);
  font-size: var(--haze-text-sm);
  flex-shrink: 0;

  &:hover {
    color: var(--haze-color-text);
  }
`;

export const historyQuery = css`
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

export const historyQueryMono = css`
  font-family: var(--haze-font-mono);
`;

export const historyType = css`
  font-size: 10px;
  padding: 2px var(--haze-space-2);
  border-radius: var(--haze-radius-sm);
  background: var(--haze-color-bg-muted);
  color: var(--haze-color-text-muted);
  flex-shrink: 0;
`;
