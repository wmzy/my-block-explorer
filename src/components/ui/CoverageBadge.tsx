import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Tag as HazeTag } from 'haze-ui/components/Tag';
import 'haze-ui/css/tag.css';

import { t, useLocale } from '@/i18n';
import type { MessageKey } from '@/i18n/catalog/en';

export type CoverageLevel =
  'live' | 'cached-immutable' | 'discovered' | 'sampled' | 'partial' | 'unavailable';

const COVERAGE_WORD_KEYS: Record<CoverageLevel, MessageKey> = {
  'live': 'coverage.word.live',
  'cached-immutable': 'coverage.word.cachedImmutable',
  'discovered': 'coverage.word.discovered',
  'sampled': 'coverage.word.sampled',
  'partial': 'coverage.word.partial',
  'unavailable': 'coverage.word.unavailable',
};

/** The localized vocabulary word for a coverage level (badge, legend, tests). */
export function coverageWord(level: CoverageLevel): string {
  return t(COVERAGE_WORD_KEYS[level]);
}

const COVERAGE_SEVERITY: Record<CoverageLevel, number> = {
  'live': 0,
  'cached-immutable': 1,
  'discovered': 2,
  'sampled': 3,
  'partial': 4,
  'unavailable': 5,
};

export function worstCoverage(a: CoverageLevel, b: CoverageLevel): CoverageLevel {
  return COVERAGE_SEVERITY[a] >= COVERAGE_SEVERITY[b] ? a : b;
}

export type CoverageSource = {
  readonly level: CoverageLevel;
  readonly detail: string;
};

export type CoverageSummary = {
  readonly level: CoverageLevel;
  readonly label: string;
  readonly detail: readonly string[];
};

const coverageLabel = (level: CoverageLevel): string =>
  t('coverage.label', { level: coverageWord(level) });

export function aggregateCoverage(sources: readonly CoverageSource[]): CoverageSummary {
  if (sources.length === 0) {
    return { level: 'unavailable', label: coverageLabel('unavailable'), detail: [] };
  }
  const level = sources.reduce<CoverageLevel>(
    (worst, source) => worstCoverage(worst, source.level),
    'live',
  );
  return {
    level,
    label: coverageLabel(level),
    detail: sources.map(source => source.detail),
  };
}

const LEVEL_TAG_VARIANT: Record<
  CoverageLevel,
  'default' | 'primary' | 'success' | 'warning' | 'danger'
> = {
  'live': 'success',
  'cached-immutable': 'primary',
  'discovered': 'default',
  'sampled': 'default',
  'partial': 'warning',
  'unavailable': 'danger',
};

export const COVERAGE_GLYPHS: Record<CoverageLevel, ReactNode> = {
  'live': (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <circle cx="5" cy="5" r="4" fill="currentColor" />
    </svg>
  ),
  'cached-immutable': (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="currentColor" />
    </svg>
  ),
  'discovered': (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  ),
  'sampled': (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M5 1 9.3 9H0.7Z" fill="currentColor" />
    </svg>
  ),
  'partial': (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <circle cx="5" cy="5" r="4" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5 1a4 4 0 0 0 0 8Z" fill="currentColor" />
    </svg>
  ),
  'unavailable': (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path
        d="M1.8 1.8 8.2 8.2M8.2 1.8 1.8 8.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  ),
};

const rootStyle = css`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
`;

const chipRowStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
`;

const tagStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
`;

const iconStyle = css`
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
`;

const infoButtonStyle = css`
  border: none;
  background: transparent;
  padding: 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  line-height: 1;
  cursor: pointer;

  &:hover {
    color: var(--haze-color-text);
  }
`;

const detailListStyle = css`
  margin: var(--haze-space-2) 0 0;
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  max-width: 72ch;
`;

const detailLinkStyle = css`
  margin: var(--haze-space-1) 0 0 var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-xs);
  text-decoration: underline;
  text-underline-offset: 2px;

  &:hover {
    color: var(--haze-color-text);
  }
`;

type CoverageBadgeProps = {
  level: CoverageLevel;
  label: string;
  detail?: readonly string[];
  className?: string;
};

export function CoverageBadge({ level, label, detail, className }: CoverageBadgeProps) {
  useLocale();
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const hasDetail = detail !== undefined && detail.length > 0;

  return (
    <div className={cx(rootStyle, className)} data-testid="coverage-badge" data-level={level}>
      <span className={chipRowStyle}>
        <HazeTag variant={LEVEL_TAG_VARIANT[level]} size="sm" className={tagStyle}>
          <span className={iconStyle} aria-hidden="true">
            {COVERAGE_GLYPHS[level]}
          </span>
          {label}
        </HazeTag>
        {hasDetail && (
          <button
            type="button"
            className={infoButtonStyle}
            aria-expanded={open}
            aria-controls={detailId}
            aria-label={t(open ? 'coverage.toggle.hide' : 'coverage.toggle.show')}
            title={t('coverage.toggle.title')}
            data-testid="coverage-badge-toggle"
            onClick={() => setOpen(prev => !prev)}
          >
            ⓘ
          </button>
        )}
      </span>
      {open && hasDetail && (
        <>
          <ul id={detailId} className={detailListStyle} data-testid="coverage-badge-detail">
            {detail.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <TypedLink to="/about/coverage" className={detailLinkStyle}>
            {t('coverage.legendLink')}
          </TypedLink>
        </>
      )}
    </div>
  );
}
