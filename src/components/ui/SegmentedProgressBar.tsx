import { css, cx } from '@linaria/core';

import { formatNumber } from '@/util/format';
import { t, useLocale } from '@/i18n';

export type SegmentStatus = 'pending' | 'indexing' | 'paused' | 'completed' | 'error';

export type Segment = {
  rangeId: number;
  fromBlock: number;
  toBlock: number;
  currentBlock: number | null;
  status: SegmentStatus;
  progress: number;
};

type Props = {
  segments: Segment[];
  className?: string;
};

const containerStyle = css`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background: var(--haze-color-bg-muted);
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  margin-bottom: 16px;
`;

const trackStyle = css`
  flex: 1;
  height: 8px;
  background: var(--haze-color-border);
  border-radius: 4px;
  overflow: hidden;
  display: flex;
`;

const segmentStyle = css`
  height: 100%;
  position: relative;
  transition: width 0.3s ease;

  &[data-status='completed'] {
    background: var(--haze-color-success);
  }

  &[data-status='indexing'] {
    background: var(--haze-color-primary);
    animation: pulse 1.5s ease-in-out infinite;

    @keyframes pulse {
      0%,
      100% {
        opacity: 1;
      }
      50% {
        opacity: 0.7;
      }
    }
  }

  &[data-status='pending'] {
    background: var(--haze-color-text-muted);
  }

  &[data-status='paused'] {
    background: var(--haze-color-warning);
  }

  &[data-status='error'] {
    background: var(--haze-color-danger);
  }
`;

const tooltipStyle = css`
  position: relative;

  &::after {
    content: attr(data-tooltip);
    position: absolute;
    bottom: 100%;
    left: 50%;
    transform: translateX(-50%);
    padding: 4px 8px;
    background: var(--haze-color-text);
    color: var(--haze-color-text-inverse);
    font-size: 11px;
    white-space: nowrap;
    border-radius: 4px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s;
    z-index: 10;
    margin-bottom: 4px;
  }

  &:hover::after {
    opacity: 1;
  }
`;

const legendStyle = css`
  display: flex;
  gap: 12px;
  font-size: 11px;
  color: var(--haze-color-text-muted);
  margin-top: 8px;
`;

const legendItemStyle = css`
  display: flex;
  align-items: center;
  gap: 4px;
`;

const statusDotStyle = css`
  width: 8px;
  height: 8px;
  border-radius: 50%;
`;

function getTooltipText(segment: Segment): string {
  const from = formatNumber(segment.fromBlock);
  const to = formatNumber(segment.toBlock);
  const pct = segment.progress.toFixed(1);

  if (segment.status === 'completed') {
    return t('ui.segBar.tooltip.completed', { from, to });
  }
  if (segment.status === 'pending') {
    return t('ui.segBar.tooltip.pending', { from, to });
  }
  if (segment.status === 'indexing') {
    return t('ui.segBar.tooltip.indexing', { from, to, pct });
  }
  if (segment.status === 'paused') {
    return t('ui.segBar.tooltip.paused', { from, to });
  }
  return t('ui.segBar.tooltip.error', { from, to });
}

export function SegmentedProgressBar({ segments, className }: Props) {
  useLocale();
  if (segments.length === 0) {
    return (
      <div className={cx(containerStyle, className)}>
        <span style={{ color: 'var(--haze-color-text-muted)', fontSize: '13px' }}>
          {t('ui.segBar.noRanges')}
        </span>
      </div>
    );
  }

  const blockSpan = (s: Segment): number => Math.max(1, s.toBlock - s.fromBlock + 1);
  const totalBlocks = segments.reduce((sum, s) => sum + blockSpan(s), 0);

  return (
    <div className={cx(containerStyle, className)}>
      <div className={trackStyle}>
        {segments.map(segment => {
          const width = totalBlocks > 0 ? (blockSpan(segment) / totalBlocks) * 100 : 0;

          return (
            <div
              key={segment.rangeId}
              className={tooltipStyle}
              data-tooltip={getTooltipText(segment)}
              style={{ width: `${width}%` }}
            >
              <div
                className={segmentStyle}
                data-status={segment.status}
                style={{ width: `${segment.progress}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className={legendStyle}>
        <div className={legendItemStyle}>
          <div className={statusDotStyle} style={{ background: 'var(--haze-color-success)' }} />
          <span>{t('ui.segBar.status.completed')}</span>
        </div>
        <div className={legendItemStyle}>
          <div className={statusDotStyle} style={{ background: 'var(--haze-color-primary)' }} />
          <span>{t('ui.segBar.status.indexing')}</span>
        </div>
        <div className={legendItemStyle}>
          <div className={statusDotStyle} style={{ background: 'var(--haze-color-warning)' }} />
          <span>{t('ui.segBar.status.paused')}</span>
        </div>
        <div className={legendItemStyle}>
          <div className={statusDotStyle} style={{ background: 'var(--haze-color-danger)' }} />
          <span>{t('ui.segBar.status.error')}</span>
        </div>
        <div className={legendItemStyle}>
          <div className={statusDotStyle} style={{ background: 'var(--haze-color-text-muted)' }} />
          <span>{t('ui.segBar.status.pending')}</span>
        </div>
      </div>
    </div>
  );
}
