import { css, cx } from '@linaria/core';
import { useEffect, useRef, useState } from 'react';

import { Card, CardHeader, CardTitle } from './Card';
import { CopyButton, copyButtonBase } from './CopyButton';
import { ErrorState } from './ErrorState';
import { LazyCollapsibleHeader } from './LazyCollapsibleHeader';
import { useLazyExpand } from '@/util/useLazyExpand';
import { t, useLocale } from '@/i18n';

export type RawJsonFetcher = {
  label: string;
  load: (signal?: AbortSignal) => Promise<unknown>;
  note?: string;
};

type RawJsonProps = {
  title: string;
  fetchers: RawJsonFetcher[];
  identity: string;
};

const contentStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-5);
  padding: var(--haze-space-6);
  border-top: 1px solid var(--haze-color-border);
`;

const contentCollapsedStyle = css`
  display: none;
`;

const sectionStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
  min-width: 0;
`;

const sectionHeaderStyle = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--haze-space-3);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
`;

const preStyle = css`
  margin: 0;
  max-height: 420px;
  overflow: auto;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  background: var(--haze-color-bg-subtle);
  padding: var(--haze-space-3);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  line-height: var(--haze-leading-relaxed);
  white-space: pre;
`;

const noteStyle = css`
  margin: 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
`;

const statusStyle = css`
  margin: 0;
  color: var(--haze-color-text-muted);
`;

const copyButtonStyle = cx(
  copyButtonBase,
  css`
    font-size: var(--haze-text-xs);
    flex-shrink: 0;
  `,
);

const prettyPrint = (data: unknown): string => {
  try {
    return JSON.stringify(data, null, 2) ?? 'null';
  } catch {
    return String(data);
  }
};

type SectionPhase =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'loaded'; text: string }
  | { kind: 'error'; message: string | null };

type RawJsonSectionProps = {
  label: string;
  load: (signal?: AbortSignal) => Promise<unknown>;
  note: string | undefined;
  active: boolean;
};

function RawJsonSection({ label, load, note, active }: RawJsonSectionProps) {
  useLocale();
  const [phase, setPhase] = useState<SectionPhase>({ kind: 'idle' });
  const [attempts, setAttempts] = useState(0);
  const settledRef = useRef(false);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!active || note !== undefined || settledRef.current) return;
    const controller = new AbortController();
    setPhase({ kind: 'loading' });
    loadRef.current(controller.signal).then(
      data => {
        if (controller.signal.aborted) return;
        settledRef.current = true;
        setPhase({ kind: 'loaded', text: prettyPrint(data) });
      },
      error => {
        if (controller.signal.aborted) return;
        const message =
          error instanceof Error && error.message !== '' ? error.message : null;
        setPhase({ kind: 'error', message });
      },
    );
    return () => {
      controller.abort();
      setPhase(prev => (prev.kind === 'loading' ? { kind: 'idle' } : prev));
    };
  }, [active, note, attempts]);

  return (
    <div className={sectionStyle}>
      <div className={sectionHeaderStyle}>
        <span>{label}</span>
        {phase.kind === 'loaded' && <CopyButton text={phase.text} className={copyButtonStyle} />}
      </div>
      {note !== undefined ? (
        <p className={noteStyle} data-testid="raw-json-note">
          {note}
        </p>
      ) : phase.kind === 'loading' ? (
        <p className={statusStyle} data-testid="raw-json-loading">
          {t('ui.raw.fetching')}
        </p>
      ) : phase.kind === 'error' ? (
        <ErrorState
          message={phase.message ?? t('ui.raw.errorFallback')}
          onRetry={() => setAttempts(count => count + 1)}
          retryLabel={t('ui.raw.retry', { label })}
        />
      ) : phase.kind === 'loaded' ? (
        <pre className={preStyle} data-testid="raw-json-payload">
          {phase.text}
        </pre>
      ) : (
        <p className={statusStyle}>{t('ui.raw.notFetched')}</p>
      )}
    </div>
  );
}

export function RawJsonCard({ title, fetchers, identity }: RawJsonProps) {
  const { expanded, toggle: handleToggle, handleKeyDown } = useLazyExpand(identity);

  return (
    <Card>
      <CardHeader>
        <LazyCollapsibleHeader
          expanded={expanded}
          onToggle={handleToggle}
          onKeyDown={handleKeyDown}
          testId="raw-json-header"
        >
          <CardTitle>{title}</CardTitle>
        </LazyCollapsibleHeader>
      </CardHeader>
      <div className={cx(contentStyle, !expanded && contentCollapsedStyle)} aria-hidden={!expanded}>
        {fetchers.map((fetcher, index) => (
          <RawJsonSection
            key={`${identity}-${index}-${fetcher.label}-${fetcher.note ?? ''}`}
            label={fetcher.label}
            load={fetcher.load}
            note={fetcher.note}
            active={expanded}
          />
        ))}
      </div>
    </Card>
  );
}
