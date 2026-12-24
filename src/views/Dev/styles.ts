import { css, cx } from '@linaria/core';

// Cards stack on narrow screens and flow into columns from ~26rem each; nothing here has a
// fixed width, so a 390px viewport never scrolls sideways.
export const consoleGrid = css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr));
  gap: var(--haze-space-5);
  align-items: start;
`;

export const cardSlot = css`
  min-width: 0;
  overflow-wrap: anywhere;
`;

export const cardHeader = css`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
`;

export const cardHeading = css`
  min-width: 0;
`;

export const loadError = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  margin-bottom: var(--haze-space-5);
`;

export const section = css`
  margin-top: var(--haze-space-5);
  padding-top: var(--haze-space-4);
  border-top: 1px solid var(--haze-color-border);

  &:first-child {
    margin-top: 0;
    padding-top: 0;
    border-top: none;
  }
`;

export const sectionTitle = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  margin: 0 0 var(--haze-space-2);
`;

export const formRow = css`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--haze-space-2);
  margin-bottom: var(--haze-space-3);

  &:last-child {
    margin-bottom: 0;
  }
`;

export const field = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  flex: 1 1 9rem;
  min-width: 0;
  margin: 0;
`;

export const fieldLabel = css`
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-medium);
  color: var(--haze-color-text-muted);
`;

export const input = css`
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);

  &:focus-visible {
    outline: 2px solid var(--haze-color-focus-ring);
    outline-offset: -1px;
  }
`;

export const textarea = cx(
  input,
  css`
    min-height: 4.5rem;
    resize: vertical;
    line-height: var(--haze-leading-normal);
  `,
);

export const rowList = css`
  list-style: none;
  margin: 0;
  padding: 0;
`;

export const rowItem = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--haze-space-2) var(--haze-space-3);
  padding: var(--haze-space-2) 0;
  border-bottom: 1px solid var(--haze-color-bg-muted);
  word-break: break-all;

  &:last-child {
    border-bottom: none;
  }
`;

export const inlineForm = css`
  flex-basis: 100%;
  padding: var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg-subtle);
`;

export const grow = css`
  flex: 1 1 12rem;
  min-width: 0;
`;

export const mono = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  overflow-wrap: anywhere;
`;

export const muted = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

export const badge = css`
  padding: 1px 8px;
  border-radius: var(--haze-radius-sm);
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-medium);
`;

export const feedback = css`
  margin-top: var(--haze-space-3);
  font-size: var(--haze-text-sm);
  overflow-wrap: anywhere;
`;

export const stacked = css`
  display: grid;
  gap: var(--haze-space-2);
`;

export const confirmBody = css`
  margin: 0 0 var(--haze-space-4);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

export const confirmActions = css`
  display: flex;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
`;
