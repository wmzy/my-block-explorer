import { css } from '@linaria/core';

export const logRawStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  word-break: break-all;
  white-space: pre-wrap;
  margin: var(--haze-space-2) 0 0;
`;

export const stackStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-5);
`;

export const logEntryStyle = css`
  padding-bottom: var(--haze-space-4);
  border-bottom: 1px solid var(--haze-color-border);

  &:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
`;

export const logHeaderStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  font-size: var(--haze-text-xs);
`;

export const topicLinkArrowStyle = css`
  font-size: 10px;
  opacity: 0.5;
  margin-left: var(--haze-space-1);
`;

export const sourceChipStyle = css`
  display: inline-block;
  margin-left: var(--haze-space-2);
  padding: 0 var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  font-size: var(--haze-text-xs);
  line-height: 18px;
  color: var(--haze-color-text-muted);
  vertical-align: middle;
  white-space: nowrap;
`;

export const moreCandidatesStyle = css`
  color: var(--haze-color-text-muted);
  margin-left: var(--haze-space-1);
`;

export const replayCaveatStyle = css`
  margin: var(--haze-space-2) 0 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

export const safeCaveatStyle = css`
  margin: var(--haze-space-2) 0 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

export const userOpCaveatStyle = css`
  margin: 0 0 var(--haze-space-4);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

export const notFoundListStyle = css`
  margin: 12px 0 0;
  padding-left: 20px;
  display: grid;
  gap: 8px;
  color: var(--haze-color-text);
`;

export const notFoundActionButtonStyle = css`
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-family: var(--haze-font-mono);
  color: var(--haze-color-primary);
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

export const approxHintStyle = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

export const blobHashListStyle = css`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--haze-space-1);

  @media (max-width: 768px) {
    align-items: flex-start;
  }
`;

export const blobSidecarNoteStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

export const headerLinksRow = css`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: var(--haze-space-3);
`;

export const confirmationsRowStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

export const transferRowStyle = css`
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--haze-space-1) var(--haze-space-3);
  padding-bottom: var(--haze-space-4);
  border-bottom: 1px solid var(--haze-color-border);

  &:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
`;

export const transferArrowStyle = css`
  color: var(--haze-color-text-muted);
`;

export const transferAmountStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  word-break: break-all;
`;

export const transferMetaStyle = css`
  width: 100%;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

export const stateDiffAccountStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
  padding-bottom: var(--haze-space-4);
  border-bottom: 1px solid var(--haze-color-border);

  &:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
`;

export const stateDiffRowStyle = css`
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--haze-space-1) var(--haze-space-2);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
`;

export const stateDiffLabelStyle = css`
  min-width: 4.5rem;
  color: var(--haze-color-text-muted);
`;

export const stateDiffMutedStyle = css`
  margin: 0;
  color: var(--haze-color-text-muted);
`;

export const balanceChangesAmountStyle = css`
  font-family: var(--haze-font-mono);
  white-space: nowrap;
`;
