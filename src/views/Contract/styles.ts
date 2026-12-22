import { css, cx } from '@linaria/core';

export const cardStyles = css`
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  padding: 24px;
  margin-bottom: 20px;

  h2 {
    font-size: 18px;
    margin: 0 0 16px 0;
    color: var(--haze-color-text);
  }

  @media (max-width: 768px) {
    padding: 16px;
  }
`;

export const errorStyles = css`
  margin-bottom: 20px;
`;

export const badgeOk = css`
  background: var(--haze-color-success-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-success) 25%, transparent);
  color: var(--haze-color-success);
`;

export const badgeWarn = css`
  background: var(--haze-color-warning-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-warning) 25%, transparent);
  color: var(--haze-color-warning);
`;

export const badgeError = css`
  background: var(--haze-color-danger-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-danger) 25%, transparent);
  color: var(--haze-color-danger);
`;

const noticeShape = css`
  padding: 10px 14px;
  border-radius: 6px;
  word-break: break-word;
`;

export const noticeBoxOk = cx(badgeOk, noticeShape);

export const noticeBoxWarn = cx(badgeWarn, noticeShape);

export const noticeBoxError = cx(badgeError, noticeShape);

export const primaryActionButton = css`
  cursor: pointer;
  background: var(--haze-color-primary);
  border: 1px solid var(--haze-color-primary-hover);
  color: var(--haze-color-text-inverse);
  font-weight: 500;

  &:hover:not(:disabled) {
    background: var(--haze-color-primary-hover);
    border-color: var(--haze-color-primary-active);
  }

  &:disabled {
    background: var(--haze-color-primary-subtle);
    border-color: var(--haze-color-primary-subtle);
    color: var(--haze-color-text-muted);
    cursor: not-allowed;
  }
`;

export const warningActionButton = css`
  cursor: pointer;
  background: var(--haze-color-warning);
  border: 1px solid var(--haze-color-warning-hover);
  color: var(--haze-color-text-inverse);
  font-weight: 500;

  &:hover:not(:disabled) {
    background: var(--haze-color-warning-hover);
    border-color: var(--haze-color-warning-active);
  }

  &:disabled {
    background: var(--haze-color-warning-subtle);
    border-color: var(--haze-color-warning-subtle);
    color: var(--haze-color-text-muted);
    cursor: not-allowed;
  }
`;

export const secondaryActionButton = css`
  cursor: pointer;
  background: var(--haze-color-text-secondary);
  border: 1px solid var(--haze-color-text-secondary);
  color: var(--haze-color-text-inverse);
  font-weight: 500;

  &:hover:not(:disabled) {
    background: var(--haze-color-text-muted);
    border-color: var(--haze-color-text-muted);
  }

  &:disabled {
    background: var(--haze-color-bg-muted);
    border-color: var(--haze-color-border);
    color: var(--haze-color-text-muted);
    cursor: not-allowed;
  }
`;

export const verifyActionsRow = css`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 14px;
  flex-wrap: wrap;
`;

export const verifySubmitLayout = css`
  padding: 8px 18px;
  font-size: 14px;
  border-radius: 6px;
`;

export const verifyFeedbackOk = css`
  margin: 6px 0 0 0;
  font-size: 12px;
  color: var(--haze-color-success);
`;

export const verifyFeedbackDanger = css`
  margin: 6px 0 0 0;
  font-size: 12px;
  color: var(--haze-color-danger);
`;

export const cardHeaderStyles = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;

  h2 {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
`;

export const infoGridStyles = css`
  gap: 16px;
`;
