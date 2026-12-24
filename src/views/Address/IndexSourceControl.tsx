import { useState } from 'react';
import { css } from '@linaria/core';
import { Button } from '@/components/ui/Button';
import type { IndexSourceCatalogEntry } from '@/config/indexSourceCatalog';
import { addIndexSource, removeIndexSource, useIndexSources } from '@/services/indexSources';
import { errorMessage } from '@/util/errorHandler';
import { t, useLocale } from '@/i18n';

type IndexSourceControlProps = {
  chainId: number;
  address: string;
  onChanged: () => void;
};

type PendingAction = 'add' | 'remove' | null;

const sectionStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
  margin: 0 0 var(--haze-space-3);
  min-width: 0;
`;

const rowStyle = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--haze-space-2);
  min-width: 0;
`;

const statusStyle = css`
  min-width: 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  overflow-wrap: anywhere;
`;

const panelStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
  min-width: 0;
  padding: var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
`;

const catalogListStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
`;

const catalogEntryStyle = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--haze-space-2) var(--haze-space-3);
  min-width: 0;
`;

const catalogBodyStyle = css`
  flex: 1 1 220px;
  min-width: 0;
`;

const catalogTitleStyle = css`
  margin: 0 0 var(--haze-space-1);
  font-size: var(--haze-text-sm);
  font-weight: 600;
  color: var(--haze-color-text);
  overflow-wrap: anywhere;
`;

const hintStyle = css`
  margin: 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  overflow-wrap: anywhere;
`;

const formStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  min-width: 0;
`;

const labelStyle = css`
  font-size: var(--haze-text-xs);
  font-weight: 600;
  color: var(--haze-color-text-secondary);
`;

const inputStyle = css`
  width: 100%;
  min-width: 0;
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  font-size: var(--haze-text-sm);
  font-family: var(--haze-font-mono);
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text);
  transition: border-color 150ms ease;

  &:focus {
    outline: none;
    border-color: var(--haze-color-primary);
  }
`;

const formActionsStyle = css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--haze-space-2);
  margin-top: var(--haze-space-1);
`;

const errorStyle = css`
  margin: 0;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-danger);
  overflow-wrap: anywhere;
`;

export function IndexSourceControl({ chainId, address, onChanged }: IndexSourceControlProps) {
  useLocale();
  const { data, loading, error, refetch } = useIndexSources();
  const [panelOpen, setPanelOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [pending, setPending] = useState<PendingAction>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const configured = data?.sources.find(source => source.chainId === chainId);
  const catalog: IndexSourceCatalogEntry[] =
    data?.catalog.filter(entry => entry.chainId === chainId) ?? [];
  const trimmedUrl = url.trim();
  const busy = pending !== null;
  const settingsUnavailable = error !== undefined;

  const statusText = loading
    ? t('addressScan.source.checking')
    : settingsUnavailable
      ? t('addressScan.source.settingsUnavailable')
      : configured === undefined
        ? t('addressScan.source.historyHeuristic')
        : configured.origin === 'env'
          ? t('addressScan.source.configuredByEnv', { host: configured.host })
          : t('addressScan.source.configuredExternal', { host: configured.host });

  const enable = async (targetUrl: string) => {
    if (pending !== null || targetUrl === '') return;
    setPending('add');
    setActionError(null);
    try {
      await addIndexSource(chainId, targetUrl, address);
    } catch (err) {
      setActionError(errorMessage(err, t('addressScan.source.unknownError')));
      setPending(null);
      return;
    }
    setPending(null);
    setPanelOpen(false);
    setUrl('');
    void refetch();
    onChanged();
  };

  const remove = async () => {
    if (pending !== null) return;
    setPending('remove');
    setActionError(null);
    try {
      await removeIndexSource(chainId);
    } catch (err) {
      setActionError(errorMessage(err, t('addressScan.source.unknownError')));
      setPending(null);
      return;
    }
    setPending(null);
    void refetch();
    onChanged();
  };

  return (
    <section className={sectionStyle} data-testid="index-source-control">
      <div className={rowStyle}>
        <span className={statusStyle}>{statusText}</span>
        {!settingsUnavailable && configured?.origin === 'db' && (
          <Button
            variant="ghost"
            size="sm"
            data-testid="index-source-remove"
            disabled={busy}
            onClick={() => void remove()}
          >
            {t('addressScan.source.remove')}
          </Button>
        )}
        {!loading && !settingsUnavailable && (
          <Button
            variant="secondary"
            size="sm"
            data-testid="index-source-toggle"
            aria-expanded={panelOpen}
            disabled={busy}
            onClick={() => {
              setActionError(null);
              setPanelOpen(prev => !prev);
            }}
          >
            {configured !== undefined
              ? t('addressScan.source.change')
              : t('addressScan.source.add')}
          </Button>
        )}
        {busy && (
          <span className={hintStyle} role="status" data-testid="index-source-busy">
            {pending === 'add' ? t('addressScan.source.testing') : t('addressScan.source.removing')}
          </span>
        )}
      </div>
      {panelOpen && !loading && !settingsUnavailable && (
        <div className={panelStyle} data-testid="index-source-panel">
          {catalog.length === 0 ? (
            <p className={hintStyle}>{t('addressScan.source.noSuggestions')}</p>
          ) : (
            <ul className={catalogListStyle}>
              {catalog.map(entry => (
                <li
                  key={entry.host}
                  className={catalogEntryStyle}
                  data-testid={`index-source-catalog-${entry.host}`}
                >
                  <div className={catalogBodyStyle}>
                    <p className={catalogTitleStyle}>
                      {entry.name} — {entry.host}
                    </p>
                    <p className={hintStyle}>{entry.notes}</p>
                    <p className={hintStyle}>
                      {t('addressScan.source.catalogConsent', { host: entry.host })}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid={`index-source-enable-${entry.host}`}
                    disabled={busy}
                    onClick={() => void enable(entry.baseUrl)}
                  >
                    {t('addressScan.source.enable')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form
            className={formStyle}
            onSubmit={event => {
              event.preventDefault();
              void enable(trimmedUrl);
            }}
          >
            <label className={labelStyle} htmlFor="index-source-url">
              {t('addressScan.source.urlLabel')}
            </label>
            <input
              id="index-source-url"
              type="text"
              inputMode="url"
              className={inputStyle}
              data-testid="index-source-url"
              placeholder="https://explorer.example/api"
              value={url}
              onChange={event => setUrl(event.target.value)}
              disabled={busy}
              spellCheck={false}
              autoComplete="off"
            />
            <p className={hintStyle}>{t('addressScan.source.customConsent')}</p>
            <div className={formActionsStyle}>
              <Button
                size="sm"
                data-testid="index-source-add"
                disabled={busy || trimmedUrl === ''}
                onClick={() => void enable(trimmedUrl)}
              >
                {t('addressScan.source.testAndEnable')}
              </Button>
            </div>
          </form>
        </div>
      )}
      {actionError !== null && (
        <p className={errorStyle} role="alert" data-testid="index-source-error">
          {actionError}
        </p>
      )}
    </section>
  );
}
