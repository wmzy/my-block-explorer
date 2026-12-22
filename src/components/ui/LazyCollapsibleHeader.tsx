import { css, cx } from '@linaria/core';
import { ChevronIcon } from '@/components/ui/ChevronIcon';
import type { KeyboardEvent, ReactNode } from 'react';

export const lazyHeaderTitleRowStyle = css`
  display: flex;
  align-items: baseline;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  min-width: 0;
`;

export const lazyHeaderMetaStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const headerToggleStyle = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--haze-space-3);
  width: 100%;
  cursor: pointer;
  user-select: none;
`;

const chevronStyle = css`
  width: 20px;
  height: 20px;
  color: var(--haze-color-text-muted);
  transition: transform 200ms ease;
  flex-shrink: 0;
`;

const chevronExpandedStyle = css`
  transform: rotate(180deg);
`;

type LazyCollapsibleHeaderProps = {
  expanded: boolean;
  onToggle: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  testId?: string;
  children: ReactNode;
};

export function LazyCollapsibleHeader({
  expanded,
  onToggle,
  onKeyDown,
  testId,
  children,
}: LazyCollapsibleHeaderProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onClick={onToggle}
      onKeyDown={onKeyDown}
      className={headerToggleStyle}
      data-testid={testId}
    >
      {children}
      <ChevronIcon className={cx(chevronStyle, expanded && chevronExpandedStyle)} />
    </div>
  );
}
