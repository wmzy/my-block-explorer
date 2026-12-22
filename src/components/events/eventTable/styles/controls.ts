import { css, cx } from '@linaria/core';
import { pageButtonsStyle, pageInfoStyle, paginationBarStyle } from '@/components/ui/DataTable';

export const paginationContainer = cx(
  paginationBarStyle,
  css`
    flex-wrap: wrap;
    gap: 8px;
  `,
);

export const paginationControls = cx(
  pageButtonsStyle,
  css`
    align-items: center;
    flex-wrap: wrap;
  `,
);

export const paginationButton = css`
  padding: 8px 12px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  min-width: 36px;

  &:hover:not(:disabled) {
    background: var(--haze-color-bg-muted);
    border-color: var(--haze-color-border-hover);
  }

  &:disabled {
    background: var(--haze-color-bg-subtle);
    color: var(--haze-color-text-muted);
    cursor: not-allowed;
  }
`;
const fieldControlStyle = css`
  padding: 6px 8px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  font-size: 14px;

  &:focus {
    outline: none;
    border-color: var(--haze-color-primary);
    box-shadow: 0 0 0 2px var(--haze-color-focus-ring);
  }
`;

export const paginationInput = cx(
  fieldControlStyle,
  css`
    width: 60px;
    text-align: center;
  `,
);

export const exportCsvButton = css`
  padding: 8px 12px;
  margin-left: 8px;
  border: 1px solid var(--haze-color-primary);
  background: var(--haze-color-primary);
  color: var(--haze-color-text-inverse);
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  text-decoration: none;
  white-space: nowrap;

  &:hover {
    background: var(--haze-color-primary-hover);
    border-color: var(--haze-color-primary-hover);
  }

  &[aria-disabled='true'] {
    border-color: var(--haze-color-border);
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text-muted);
    cursor: not-allowed;
  }

  &:hover[aria-disabled='true'] {
    background: var(--haze-color-bg-muted);
    border-color: var(--haze-color-border);
  }
`;

export const exportLimitNotice = css`
  margin-left: 12px;
  font-size: 12px;
  color: var(--haze-color-warning);
  white-space: nowrap;
`;

export const goToPageContainer = css`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: 16px;
`;

export const controlLabelStyle = css`
  font-size: 14px;
  color: var(--haze-color-text);
`;

export const pageInfo = cx(
  pageInfoStyle,
  css`
    margin: 0 16px;
  `,
);

export const paginationSeparator = css`
  width: 1px;
  height: 24px;
  background: var(--haze-color-border);
  margin: 0 8px;
`;

export const sortControlsContainer = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px;
  background: var(--haze-color-bg-subtle);
  border-bottom: 1px solid var(--haze-color-border);
`;

export const sortOptionsContainer = css`
  display: flex;
  align-items: center;
  gap: 12px;
`;

export const sortLabel = cx(
  controlLabelStyle,
  css`
    font-weight: 500;
  `,
);

export const sortSelect = cx(
  fieldControlStyle,
  css`
    background: var(--haze-color-bg);
    color: var(--haze-color-text);
  `,
);

export const sortDirectionButton = css`
  padding: 6px 8px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  margin-left: 4px;

  &:hover {
    background: var(--haze-color-bg-muted);
  }

  &[aria-pressed='true'] {
    border-color: var(--haze-color-primary);
    background: var(--haze-color-primary-subtle);
    color: var(--haze-color-primary);
  }

  &:hover[aria-pressed='true'] {
    background: var(--haze-color-primary-subtle);
  }
`;

export const pageSizeControl = css`
  display: flex;
  align-items: center;
  gap: 8px;
`;

export const multiSortContainer = css`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
`;

export const multiSortTag = css`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  background: var(--haze-color-primary-subtle);
  color: var(--haze-color-primary);
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
`;

export const multiSortRemove = css`
  background: none;
  border: none;
  color: var(--haze-color-primary);
  cursor: pointer;
  font-size: 14px;
  font-weight: bold;
  padding: 0;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;

  &:hover {
    background: var(--haze-color-bg-muted);
  }
`;

export const addSortButton = css`
  padding: 4px 8px;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  color: var(--haze-color-text);
  cursor: pointer;
  font-size: 12px;

  &:hover {
    background: var(--haze-color-bg-muted);
  }
`;

export const performanceInfoContainer = css`
  position: absolute;
  top: 100%;
  right: 0;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: 6px;
  padding: 12px;
  box-shadow: var(--haze-shadow-lg);
  z-index: 1000;
  min-width: 200px;
  font-size: 12px;
`;

export const performanceHeader = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  font-weight: 600;
  color: var(--haze-color-text);
`;

export const performanceCloseButton = css`
  background: none;
  border: none;
  color: var(--haze-color-text-muted);
  cursor: pointer;
  font-size: 16px;
  padding: 0;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;

  &:hover {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text);
  }
`;

export const performanceMetric = css`
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
  color: var(--haze-color-text-muted);
`;

export const performanceMetricLabel = css`
  color: var(--haze-color-text);
`;

export const performanceMetricValue = css`
  color: var(--haze-color-text);
  font-weight: normal;

  &[data-highlight] {
    color: var(--haze-color-success);
    font-weight: 600;
  }
`;

export const performanceToggleButton = css`
  padding: 4px 8px;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  color: var(--haze-color-text-muted);
  cursor: pointer;
  font-size: 11px;
  margin-left: 8px;

  &:hover {
    background: var(--haze-color-bg-muted);
  }

  &[aria-pressed='true'] {
    background: var(--haze-color-info-subtle);
    border-color: var(--haze-color-info);
    color: var(--haze-color-info);
  }

  &:hover[aria-pressed='true'] {
    background: var(--haze-color-info-subtle);
  }
`;
