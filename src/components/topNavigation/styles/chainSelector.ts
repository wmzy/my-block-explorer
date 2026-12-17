import { css } from '@linaria/core';

// Chain selector styles
export const selectorWrapper = css`
  position: relative;

  /* Narrow screens: un-position the wrapper so the dropdown's containing
     block becomes the sticky nav (full viewport width) instead of the
     wrapper — the picker can then span the screen, not the wrapped row. */
  @media (max-width: 768px) {
    position: static;
  }
`;

export const selectorButton = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  padding: var(--haze-space-2) var(--haze-space-3);
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  cursor: pointer;
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-medium);
  min-width: 180px;
  height: 40px;
  font-family: var(--haze-font-sans);
  color: var(--haze-color-text);

  &:hover {
    border-color: var(--haze-color-border-hover);
  }
`;

export const selectorContent = css`
  flex: 1;
  text-align: left;
`;

export const selectorName = css`
  font-weight: var(--haze-weight-medium);
  font-size: var(--haze-text-xs);
  display: flex;
  align-items: center;
  gap: var(--haze-space-1);
`;

export const selectorMeta = css`
  font-size: 11px;
  color: var(--haze-color-text-muted);
`;

export const selectorArrow = css`
  transition: transform 0.2s;
  font-size: var(--haze-text-xs);
`;

export const selectorArrowOpen = css`
  transform: rotate(180deg);
`;

export const dropdown = css`
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: var(--haze-space-1);
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  box-shadow: var(--haze-shadow-lg);
  z-index: 1000;
  min-width: 320px;
  max-height: 400px;
  overflow: hidden;

  /* Narrow screens: anchored to the full-width nav (selectorWrapper goes
     static), the picker spans nearly the whole viewport below the wrapped
     bar — no off-screen clipping to the left of the right-anchored rule. */
  @media (max-width: 768px) {
    left: var(--haze-space-4);
    right: var(--haze-space-4);
    min-width: 0;
  }
`;

export const dropdownSearch = css`
  padding: var(--haze-space-3);
  border-bottom: 1px solid var(--haze-color-bg-muted);
`;

export const dropdownHint = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  margin-top: var(--haze-space-2);
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

export const dropdownList = css`
  max-height: 300px;
  overflow-y: auto;
`;

export const dropdownEmpty = css`
  padding: var(--haze-space-5);
  text-align: center;
  color: var(--haze-color-text-muted);
`;

export const chainItem = css`
  display: block;
  width: 100%;
  padding: var(--haze-space-3) var(--haze-space-4);
  text-align: left;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: var(--haze-text-sm);
  border-bottom: 1px solid var(--haze-color-bg-subtle);
  font-family: var(--haze-font-sans);
  color: var(--haze-color-text);

  &:hover {
    background: var(--haze-color-bg-subtle);
  }
`;

export const chainItemActive = css`
  background: var(--haze-color-primary-subtle);
`;

// Ring on the keyboard-highlighted option — same family as the native
// :focus outline, so hover, highlight, and focus read as one interaction.
export const chainItemHighlight = css`
  outline: 2px solid var(--haze-color-primary);
  outline-offset: -2px;
`;

export const chainItemRow = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

export const chainItemName = css`
  font-weight: var(--haze-weight-medium);
  display: flex;
  align-items: center;
  gap: var(--haze-space-1);
`;

export const testnetBadge = css`
  font-size: 10px;
  background: color-mix(in srgb, var(--haze-color-warning) 15%, transparent);
  color: var(--haze-color-warning);
  padding: 2px var(--haze-space-2);
  border-radius: var(--haze-radius-full);
`;

export const chainItemMeta = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

// Dropdown footer holding the custom-chain entry point: a quiet action
// row separated from the chain list, expanding into the shared
// AddCustomChainForm in place.
export const dropdownFooter = css`
  border-top: 1px solid var(--haze-color-border);
  padding: var(--haze-space-3);
  background: var(--haze-color-bg-subtle);
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
  /* The expanded form + its feedback must fit inside the capped dropdown;
     overflow scrolls instead of clipping silently. */
  max-height: 300px;
  overflow-y: auto;
`;

export const addChainButton = css`
  display: block;
  width: 100%;
  padding: var(--haze-space-2) var(--haze-space-3);
  text-align: left;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  font-family: var(--haze-font-sans);
  border-radius: var(--haze-radius-md);

  &:hover {
    color: var(--haze-color-primary);
    background: var(--haze-color-primary-subtle);
  }
`;
