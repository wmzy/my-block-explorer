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

export const opcodeSectionStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
`;

export const opcodeSectionTitleStyle = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
`;

export const opcodeMonoStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  overflow-wrap: anywhere;
`;

export const opcodeFailedItemStyle = css`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--haze-space-2);
  padding-bottom: var(--haze-space-4);
  border-bottom: 1px solid var(--haze-color-border);

  &:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
`;

export const opcodeFailedErrorStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-danger);
  overflow-wrap: anywhere;
`;

export const opcodeMonoButtonStyle = css`
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-primary);
  cursor: pointer;
  text-align: left;

  &:hover,
  &[aria-expanded='true'] {
    text-decoration: underline;
  }
`;

export const opcodeStepWindowStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  width: 100%;
  min-width: 0;
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  overflow-x: auto;
`;

export const opcodeStepRowStyle = css`
  display: flex;
  flex-wrap: wrap;
  gap: var(--haze-space-1) var(--haze-space-3);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  white-space: nowrap;
`;

export const opcodeStepTargetStyle = css`
  padding: 0 var(--haze-space-2);
  background: var(--haze-color-bg-subtle);
  box-shadow: inset 2px 0 0 var(--haze-color-primary);
`;

export const opcodePartialLineStyle = css`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--haze-space-2);
  margin: 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

export const opcodeFrameTitleRowStyle = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--haze-space-2);
`;

export const opcodeFrameSelectStyle = css`
  max-width: 100%;
  padding: var(--haze-space-1) var(--haze-space-2);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  font: inherit;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
`;

export const opcodeFrameActionsStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
`;

export const opcodeFrameActionRowStyle = css`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--haze-space-2) var(--haze-space-3);
`;

export const opcodeFrameViewGroupStyle = css`
  display: inline-flex;
  align-self: flex-start;
  gap: var(--haze-space-1);
  padding: var(--haze-space-1);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  background: var(--haze-color-bg-subtle);
`;

export const opcodeFrameViewButtonStyle = css`
  border: none;
  background: transparent;
  padding: var(--haze-space-1) var(--haze-space-2);
  border-radius: var(--haze-radius-md);
  font-size: var(--haze-text-xs);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text-muted);
  cursor: pointer;
  white-space: nowrap;

  &:hover {
    color: var(--haze-color-text);
  }

  &[aria-pressed='true'] {
    background: var(--haze-color-bg);
    color: var(--haze-color-text);
    box-shadow: inset 0 0 0 1px var(--haze-color-border);
  }
`;

export const opcodeFrameExecutedLabelStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

export const opcodeFrameIndexStyle = css`
  color: var(--haze-color-text-muted);
`;

export const opcodeFrameStackCellStyle = css`
  margin-left: auto;
  max-width: 16rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--haze-color-text-muted);
`;

export const opcodeFrameCountStyle = css`
  color: var(--haze-color-text-muted);
`;

export const opcodeFrameSourceCellStyle = css`
  max-width: 18rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--haze-color-text-muted);
`;

export const opcodeFrameExecutedStyle = css`
  padding: 0 var(--haze-space-2);
  box-shadow: inset 2px 0 0 var(--haze-color-primary);
`;
