import { css } from '@linaria/core';

export const containerStyles = css`
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  padding: 20px;
  margin-bottom: 20px;
`;

export const headerStyles = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;

  /* Narrow screens: heading, creation note, and action buttons stack
     instead of squeezing into one ~340px row. */
  @media (max-width: 768px) {
    flex-wrap: wrap;
    gap: 8px;
  }

  h3 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--haze-color-text);
  }

  .creation-info {
    font-size: 13px;
    color: var(--haze-color-text-muted);
  }
`;

export const rangeListStyles = css`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

export const rangeItemStyles = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 6px;

  &:hover {
    background: var(--haze-color-bg-muted);
  }

  /* Narrow screens: range facts and their action buttons cannot share one
     ~340px row — facts stack above the buttons (which then get the full
     row width for their long labels). */
  @media (max-width: 768px) {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
`;

export const rangeInfoStyles = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;

  .range-blocks {
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: 'SF Mono', Monaco, monospace;
    font-size: 13px;
  }

  .range-progress {
    font-size: 12px;
    color: var(--haze-color-text-muted);
  }
`;

export const statusBadgeStyles = css`
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  text-transform: uppercase;

  &.pending {
    background: var(--haze-color-warning-subtle);
    color: var(--haze-color-warning);
  }

  &.indexing {
    background: var(--haze-color-info-subtle);
    color: var(--haze-color-info);
  }

  &.paused {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text-secondary);
  }

  &.completed {
    background: var(--haze-color-success-subtle);
    color: var(--haze-color-success);
  }

  &.error {
    background: var(--haze-color-danger-subtle);
    color: var(--haze-color-danger);
  }
`;

export const directionBadgeStyles = css`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  background: var(--haze-color-bg-muted);
  border-radius: 4px;
  font-size: 11px;
  color: var(--haze-color-text);

  svg {
    width: 12px;
    height: 12px;
  }
`;

export const stalenessBannerStyles = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2, 8px);
  margin-bottom: 12px;
  padding: var(--haze-space-2, 8px) var(--haze-space-3, 12px);
  font-size: var(--haze-text-sm, 13px);
  color: var(--haze-color-text-secondary);
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md, 6px);
`;

export const stalenessDotStyles = css`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--haze-color-warning);
`;

export const actionButtonStyles = css`
  padding: 6px 12px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover:not(:disabled) {
    background: var(--haze-color-bg-muted);
    border-color: var(--haze-color-border-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &.primary {
    background: var(--haze-color-primary);
    border-color: var(--haze-color-primary);
    color: var(--haze-color-text-inverse);

    &:hover:not(:disabled) {
      background: var(--haze-color-primary-hover);
    }
  }

  &.danger {
    background: var(--haze-color-danger);
    border-color: var(--haze-color-danger);
    color: var(--haze-color-text-inverse);

    &:hover:not(:disabled) {
      background: var(--haze-color-danger-hover);
    }
  }
`;

export const addFormStyles = css`
  display: flex;
  gap: 12px;
  align-items: flex-end;
  padding: 16px;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 6px;
  margin-top: 16px;

  /* Narrow screens: from/to/direction fields wrap onto their own rows,
     each field taking the full row width (the 120px desktop slivers are
     unusable for 8-digit block numbers on a phone). */
  @media (max-width: 768px) {
    flex-wrap: wrap;

    input,
    select,
    button {
      width: 100%;
    }
  }
`;

export const quickActionsStyles = css`
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  padding: 12px 16px;
  background: var(--haze-color-info-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 6px;
  margin-top: 16px;
`;

export const quickButtonStyles = css`
  padding: 6px 12px;
  border: 1px solid var(--haze-color-info);
  border-radius: 4px;
  background: var(--haze-color-bg);
  color: var(--haze-color-info);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover:not(:disabled) {
    background: var(--haze-color-info-subtle);
    border-color: var(--haze-color-info-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

export const inputGroupStyles = css`
  display: flex;
  flex-direction: column;
  gap: 4px;

  label {
    font-size: 12px;
    font-weight: 500;
    color: var(--haze-color-text);
  }

  input,
  select {
    padding: 8px 12px;
    border: 1px solid var(--haze-color-border);
    border-radius: 4px;
    font-size: 13px;
    width: 120px;

    &:focus {
      outline: none;
      border-color: var(--haze-color-primary);
      box-shadow: 0 0 0 2px var(--haze-color-focus-ring);
    }
  }
`;

export const warningStyles = css`
  padding: 12px 16px;
  background: var(--haze-color-warning-subtle);
  border: 1px solid var(--haze-color-warning);
  border-radius: 6px;
  margin-top: 12px;
  font-size: 13px;
  color: var(--haze-color-warning);

  strong {
    font-weight: 600;
  }
`;

export const emptyStateStyles = css`
  text-align: center;
  padding: 24px;
  color: var(--haze-color-text-muted);
  font-size: 14px;
`;
