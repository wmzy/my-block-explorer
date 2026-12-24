import { css } from '@linaria/core';

export const nonceHint = css`
  margin-left: var(--haze-space-1);
  padding: 0;
  border: none;
  background: transparent;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
  line-height: 1;
  cursor: pointer;

  &:hover {
    color: var(--haze-color-text);
  }
`;

export const labelChip = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
  padding: 0 var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: 999px;
  background: var(--haze-color-bg-muted);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  max-width: 100%;
  overflow-wrap: anywhere;
`;

export const labelEditButton = css`
  border: none;
  background: none;
  padding: 0 var(--haze-space-1);
  color: var(--haze-color-text-muted);
  cursor: pointer;
  font-size: var(--haze-text-sm);

  &:hover {
    color: var(--haze-color-text);
  }
`;

export const labelBuiltinMark = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

export const labelPackMark = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

export const labelUpdated = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;

  @media (max-width: 768px) {
    white-space: normal;
  }
`;

export const labelAddButton = css`
  border: none;
  background: none;
  padding: 0;
  color: var(--haze-color-text-muted);
  cursor: pointer;
  font-size: var(--haze-text-sm);
  text-decoration: underline dotted;

  &:hover {
    color: var(--haze-color-text);
  }
`;

export const labelEditor = css`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--haze-space-2);
  width: 100%;

  @media (max-width: 768px) {
    align-items: stretch;
  }
`;

export const labelEditorRow = css`
  display: flex;
  gap: var(--haze-space-2);
  width: 100%;
`;

export const labelInput = css`
  flex: 1;
  min-width: 0;
`;

export const labelHint = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  margin: 0;
  text-align: right;

  @media (max-width: 768px) {
    text-align: left;
  }
`;

export const summaryStatsStyle = css`
  margin: 0 0 var(--haze-space-4);
  padding-bottom: var(--haze-space-4);
  border-bottom: 1px solid var(--haze-color-bg-muted);
`;

export const summaryStatsGrid = css`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--haze-space-3) var(--haze-space-4);

  @media (max-width: 768px) {
    grid-template-columns: repeat(2, 1fr);
  }
`;

export const summaryStatsCell = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  min-width: 0;
`;

export const summaryStatsLabel = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  white-space: nowrap;
`;

export const summaryStatsValue = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  overflow-wrap: anywhere;
`;

export const summaryStatsCaveat = css`
  margin: var(--haze-space-3) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
`;
