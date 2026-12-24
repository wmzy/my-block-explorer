import { css, cx } from '@linaria/core';
import { Button } from './Button';
import { cloneElement, isValidElement } from 'react';
import type { ReactNode } from 'react';
import { t, useLocale } from '@/i18n';

export const tableShellStyle = css`
  background: var(--haze-color-bg);
  border-radius: var(--haze-radius-lg);
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
`;

const tableContainer = cx(
  tableShellStyle,
  css`
    border: 1px solid var(--haze-color-border);
  `,
);

export const tableBaseStyle = css`
  width: 100%;
  min-width: max-content;
  border-collapse: collapse;
`;

const tableStyle = cx(
  tableBaseStyle,
  css`
    font-family: var(--haze-font-sans);
    font-size: var(--haze-text-sm);
    color: var(--haze-color-text);
    font-variant-numeric: tabular-nums;

    th {
      background: var(--haze-color-bg-subtle);
      padding: var(--haze-space-3) var(--haze-space-4);
      text-align: left;
      font-weight: var(--haze-weight-semibold);
      font-size: var(--haze-text-xs);
      color: var(--haze-color-text-muted);
      border-bottom: 1px solid var(--haze-color-border);
      white-space: nowrap;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    td {
      padding: var(--haze-space-3) var(--haze-space-4);
      border-bottom: 1px solid var(--haze-color-bg-muted);
      font-size: var(--haze-text-sm);
      color: var(--haze-color-text);
      transition: background-color var(--haze-duration-fast, 0.12s) var(--haze-ease, ease);
    }

    tr:last-child td {
      border-bottom: none;
    }

    tr:hover td {
      background: var(--haze-color-bg-subtle);
    }
  `,
);

export const paginationBarStyle = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--haze-space-4);
  border-top: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg-subtle);
`;

const paginationStyle = cx(
  paginationBarStyle,
  css`
    @media (max-width: 768px) {
      flex-wrap: wrap;
      gap: var(--haze-space-2);
    }
  `,
);

export const pageInfoStyle = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

export const pageButtonsStyle = css`
  display: flex;
  gap: var(--haze-space-2);
`;

export const linkStyle = css`
  color: var(--haze-color-primary);
  text-decoration: none;
  font-family: var(--haze-font-mono);

  &:hover {
    text-decoration: underline;
  }
`;

export const monoStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
`;

type ScopedElement = { children?: ReactNode; scope?: string };

const tagColumnCells = (node: ReactNode): ReactNode => {
  if (Array.isArray(node)) return node.map(tagColumnCells);
  if (!isValidElement<ScopedElement>(node)) return node;
  if (node.type === 'th') {
    return cloneElement(node, { scope: 'col' });
  }
  if (node.type === 'tr') {
    return cloneElement(node, undefined, tagColumnCells(node.props.children));
  }
  return node;
};

const withColumnScopes = (node: ReactNode): ReactNode => {
  if (Array.isArray(node)) return node.map(withColumnScopes);
  if (!isValidElement<ScopedElement>(node)) return node;
  if (node.type === 'thead') {
    return cloneElement(node, undefined, tagColumnCells(node.props.children));
  }
  return node;
};

type DataTableProps = {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  caption?: string;
};

export function DataTable({ children, className, ariaLabel, caption }: DataTableProps) {
  return (
    <div className={cx(tableContainer, className)}>
      <table className={tableStyle} aria-label={ariaLabel}>
        {caption !== undefined && <caption className="sr-only">{caption}</caption>}
        {withColumnScopes(children)}
      </table>
    </div>
  );
}

type PaginationProps = {
  page: number;
  pageInfo?: string;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  prevLabel?: string;
  nextLabel?: string;
};

export function Pagination({
  page,
  pageInfo,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  prevLabel,
  nextLabel,
}: PaginationProps) {
  useLocale();
  return (
    <div className={paginationStyle}>
      <span className={pageInfoStyle}>{pageInfo ?? t('ui.pagination.page', { page })}</span>
      <div className={pageButtonsStyle}>
        <Button variant="secondary" size="sm" disabled={!hasPrev} onClick={onPrev}>
          {prevLabel ?? t('ui.pagination.prev')}
        </Button>
        <Button variant="secondary" size="sm" disabled={!hasNext} onClick={onNext}>
          {nextLabel ?? t('ui.pagination.next')}
        </Button>
      </div>
    </div>
  );
}
