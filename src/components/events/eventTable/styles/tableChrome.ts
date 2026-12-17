import { css, cx } from '@linaria/core';
import { tableBaseStyle, tableShellStyle } from '@/components/ui/DataTable';

// Styles: Linaria `css` classes over haze theme tokens (dark-theme safe).
// DOM structure is unchanged from the former styled layer. The card shell
// and table skeleton are the shared DataTable bases (single-sourced there);
// only EventTable's deltas live here.
export const tableContainer = cx(
  tableShellStyle,
  css`
    box-shadow: var(--haze-shadow-md);
    /* The card never scrolls vertically — the pager below owns the page
       height, and a second scroll pane would nest inside it. */
    overflow-y: hidden;
  `,
);

export const tableStyle = cx(
  tableBaseStyle,
  css`
    font-size: 14px;
  `,
);

export const tableHeader = css`
  background: var(--haze-color-bg-subtle);
  border-bottom: 1px solid var(--haze-color-border);
`;

export const tableHeaderCell = css`
  padding: 12px 16px;
  text-align: left;
  font-weight: 600;
  color: var(--haze-color-text);
  user-select: none;
  position: relative;

  &:hover {
    background: var(--haze-color-bg-muted);
  }
`;

// Sortable header cells add the pointer cursor; composed after tableHeaderCell.
export const tableHeaderCellSortable = css`
  cursor: pointer;
`;

export const sortIndicator = css`
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--haze-color-text-muted);
  font-size: 12px;
`;

export const tableBody = css`
  & tr {
    border-bottom: 1px solid var(--haze-color-border);

    &:hover {
      background: var(--haze-color-bg-subtle);
    }
  }
`;

export const tableCell = css`
  padding: 12px 16px;
  color: var(--haze-color-text);
  vertical-align: top;
`;

export const eventNameCell = css`
  font-family: var(--haze-font-mono);
  font-weight: 600;
  color: var(--haze-color-primary);
`;

// Muted marker for rows whose block is not finalized yet: the event may still
// be reorged out until then.
export const unfinalizedBadge = css`
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 500;
  font-family: inherit;
  color: var(--haze-color-warning);
  background: var(--haze-color-warning-subtle);
  vertical-align: middle;
`;

export const valueCell = css`
  font-family: var(--haze-font-mono);
  font-weight: 600;
  color: var(--haze-color-success);
`;

export const timestampCell = css`
  color: var(--haze-color-text-muted);
  font-size: 12px;
`;

// ─── Raw-log disclosure ──────────────────────────────────────────────────────
// Leading cell with the chevron toggle, plus the expandable detail row that
// renders the verbatim indexed log fields (topics, data hex, log identity).

export const loadingContainer = css`
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 48px;
  color: var(--haze-color-text-muted);
`;

// The events loading pane's spinner: the shared border-spinner base
// (Button's spinnerBase export) at 24px, recolored to the table's muted
// track and primary-lit quadrant — identical 2px geometry and 1s linear
// cadence; only size and colors are site deltas.
export const loadingSpinner = css`
  width: 24px;
  height: 24px;
  --spinner-track: var(--haze-color-border);
  --spinner-indicator: var(--haze-color-primary);
`;
