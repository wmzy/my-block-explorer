import { useState, type KeyboardEvent } from 'react';
import { css } from '@linaria/core';
import { useChainlessNav } from '@/views/chainNav';

import TopNavigation from '@/components/TopNavigation';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { BackendOfflineState, EmptyState } from '@/components/ui/ErrorState';
import { useReconnectRefetch } from '@/util/useReconnectRefetch';
import { AdminErrorNotice, AdminGateCard, gateText } from '@/views/adminConsoleShared';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import {
  runSqlQuery,
  useSqlTables,
  type SqlCellValue,
  type SqlQueryResult,
} from '@/services/sqlConsole';
import { adminGateFromError } from '@/util/adminGate';
import { readStorageItem, writeStorageItem } from '@/util/storageAccess';
import { SQL_CONSOLE_STORAGE_KEY } from '@/util/storageKeys';
import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import { t, tPlural, useLocale } from '@/i18n';

export { SQL_CONSOLE_STORAGE_KEY as SQL_HISTORY_KEY };
export const SQL_HISTORY_MAX = 10;

export function readSqlHistory(): string[] {
  const raw = readStorageItem(SQL_CONSOLE_STORAGE_KEY);
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((entry): entry is string => typeof entry === 'string')
    .slice(0, SQL_HISTORY_MAX);
}

export function pushSqlHistory(history: string[], query: string): string[] {
  const trimmed = query.trim();
  if (trimmed === '') return history;
  return [trimmed, ...history.filter(entry => entry !== trimmed)].slice(0, SQL_HISTORY_MAX);
}

function persistSqlHistory(history: string[]): void {
  writeStorageItem(SQL_CONSOLE_STORAGE_KEY, JSON.stringify(history));
}

export type SqlAdminGate = 'unconfigured' | 'unauthorized';

export function formatSqlCell(cell: SqlCellValue): string {
  if (cell === null) return 'NULL';
  if (typeof cell === 'string') return cell;
  if (typeof cell === 'number' || typeof cell === 'boolean') return String(cell);
  return JSON.stringify(cell) ?? String(cell);
}

const consoleLayout = css`
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: var(--haze-space-5);
  align-items: start;

  @media (max-width: 900px) {
    grid-template-columns: 1fr;
  }
`;

const sidebar = css`
  font-size: var(--haze-text-sm);
  position: sticky;
  top: var(--haze-space-4);
  max-height: calc(100vh - 120px);
  overflow-y: auto;
`;

const sidebarTitle = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text-muted);
  margin: 0 0 var(--haze-space-2);
  text-transform: uppercase;
  letter-spacing: 0.04em;
`;

const sidebarNote = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  margin: 0 0 var(--haze-space-2);
`;

const sidebarTable = css`
  display: block;
  width: 100%;
  text-align: left;
  background: none;
  border: none;
  padding: var(--haze-space-1) 0;
  color: var(--haze-color-text);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  cursor: pointer;

  &:hover {
    color: var(--haze-color-primary);
    text-decoration: underline;
  }
`;

const sidebarColumns = css`
  margin: 0 0 var(--haze-space-3);
  padding-left: var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  line-height: var(--haze-leading-relaxed);
  word-break: break-all;
`;

const editorCard = css`
  padding: var(--haze-space-4);
`;

const editorArea = css`
  display: block;
  width: 100%;
  min-height: 150px;
  resize: vertical;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
  padding: var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);

  &:focus-visible {
    outline: 2px solid var(--haze-color-primary);
    outline-offset: -1px;
  }
`;

const editorActions = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  margin-top: var(--haze-space-3);
`;

const shortcutHint = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

const historySection = css`
  margin-top: var(--haze-space-4);
`;

const historyTitle = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text-muted);
  margin: 0 0 var(--haze-space-2);
`;

const historyItem = css`
  display: block;
  width: 100%;
  text-align: left;
  background: none;
  border: none;
  padding: var(--haze-space-1) 0;
  color: var(--haze-color-primary);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  &:hover {
    text-decoration: underline;
  }
`;

const resultsSection = css`
  margin-top: var(--haze-space-5);
`;

const resultsMeta = css`
  display: flex;
  align-items: baseline;
  gap: var(--haze-space-3);
  margin-bottom: var(--haze-space-3);
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
`;

const runErrorBox = css`
  margin-top: var(--haze-space-4);
`;

const gateCode = css`
  align-self: flex-start;
  padding: var(--haze-space-1) var(--haze-space-3);
  border-radius: var(--haze-radius-sm);
  background: color-mix(in srgb, var(--haze-color-warning) 12%, transparent);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  word-break: break-all;
`;

const cellStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  white-space: nowrap;
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
`;

function SqlGateCard({ gate }: { gate: SqlAdminGate }) {
  useLocale();
  return (
    <AdminGateCard title={t('sql.gate.title')}>
      <p className={gateText}>
        {gate === 'unconfigured'
          ? t('sql.gate.unconfigured')
          : t('sql.gate.unauthorized')}
      </p>
      {gate === 'unconfigured' && (
        <code className={gateCode}>ADMIN_TOKEN=your-local-secret pnpm dev:server</code>
      )}
      <p className={gateText}>
        {gate === 'unconfigured'
          ? t('sql.gate.unconfiguredNext')
          : t('sql.gate.unauthorizedNote')}
      </p>
    </AdminGateCard>
  );
}

function SqlResults({ result }: { result: SqlQueryResult }) {
  useLocale();
  return (
    <section className={resultsSection} aria-label={t('sql.results.aria')}>
      <div className={resultsMeta}>
        <span>{tPlural('sql.results.rowCount', result.rowCount)}</span>
        {result.truncated && (
          <span title={t('sql.results.truncatedTitle')}>
            {t('sql.results.truncated')}
          </span>
        )}
      </div>
      {result.rowCount === 0 ? (
        <EmptyState message={t('sql.results.empty')} />
      ) : (
        <DataTable>
          <thead>
            <tr>
              {result.columns.map(column => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, columnIndex) => (
                  <td key={columnIndex} className={cellStyle} title={formatSqlCell(cell)}>
                    {formatSqlCell(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}

export default function SqlConsole() {
  useLocale();
  const { navChainId, handleNavChainChange } = useChainlessNav();

  const tables = useSqlTables();
  const [queryText, setQueryText] = useState('');
  const [result, setResult] = useState<SqlQueryResult | null>(null);
  const [runError, setRunError] = useState<unknown>(null);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<string[]>(readSqlHistory);

  const {
    handleRetryConnection: retryTablesConnection,
    retryingConnection: retryingTablesConnection,
  } = useReconnectRefetch(() => void tables.refetch());

  const gate = adminGateFromError(runError) ?? adminGateFromError(tables.error);

  const runQuery = async () => {
    const query = queryText.trim();
    if (query === '' || running) return;
    setRunning(true);
    setRunError(null);
    setHistory(current => {
      const next = pushSqlHistory(current, query);
      persistSqlHistory(next);
      return next;
    });
    try {
      setResult(await runSqlQuery(query));
    } catch (error) {
      setResult(null);
      setRunError(error);
    } finally {
      setRunning(false);
    }
  };

  const {
    handleRetryConnection: retryRunConnection,
    retryingConnection: retryingRunConnection,
  } = useReconnectRefetch(() => void runQuery());

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void runQuery();
    }
  };

  const sidebarTableList = tables.data ?? [];

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <PageContainer>
        <PageHeader
          title={t('sql.title')}
          chainInfo={t('sql.chainInfo')}
        />
        {gate ? (
          <SqlGateCard gate={gate} />
        ) : (
          <div className={consoleLayout}>
            <aside className={sidebar} aria-label={t('sql.sidebar.aria')}>
              <h2 className={sidebarTitle}>{t('sql.sidebar.tables')}</h2>
              {tables.loading ? (
                <p className={sidebarNote}>{t('sql.sidebar.loading')}</p>
              ) : tables.error ? (
                isBackendUnreachable(tables.error) ? (
                  <BackendOfflineState
                    onRetryConnection={() => void retryTablesConnection()}
                    retryConnectionPending={retryingTablesConnection}
                  />
                ) : (
                  <div>
                    <p className={sidebarNote}>
                      {t('sql.sidebar.unavailable', {
                        error: errorMessage(tables.error, t('sql.sidebar.unknownError')),
                      })}
                    </p>
                    <Button variant="outline" size="sm" onClick={() => void tables.refetch()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                )
              ) : sidebarTableList.length === 0 ? (
                <p className={sidebarNote}>{t('sql.sidebar.empty')}</p>
              ) : (
                sidebarTableList.map(({ table, columns }) => (
                  <div key={table}>
                    <button
                      type="button"
                      className={sidebarTable}
                      onClick={() => setQueryText(`SELECT *\nFROM "${table}"\nLIMIT 100;`)}
                      title={t('sql.sidebar.fillTitle', { table })}
                    >
                      {table}
                    </button>
                    <div className={sidebarColumns}>{columns.join(', ')}</div>
                  </div>
                ))
              )}
            </aside>

            <main>
              <Card className={editorCard}>
                <textarea
                  className={editorArea}
                  value={queryText}
                  onChange={event => setQueryText(event.target.value)}
                  onKeyDown={handleEditorKeyDown}
                  placeholder={'SELECT *\nFROM transactions\nLIMIT 100;'}
                  spellCheck={false}
                  aria-label={t('sql.editor.aria')}
                  data-testid="sql-editor"
                />
                <div className={editorActions}>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void runQuery()}
                    disabled={running || queryText.trim() === ''}
                  >
                    {running ? t('sql.editor.running') : t('sql.editor.run')}
                  </Button>
                  <span className={shortcutHint}>⌘/Ctrl + Enter</span>
                </div>
              </Card>

              {runError !== null && (
                <div className={runErrorBox} role="alert">
                  <AdminErrorNotice
                    error={runError}
                    onRetryConnection={() => void retryRunConnection()}
                    retryConnectionPending={retryingRunConnection}
                    rateCopy={t('sql.rateCopy')}
                    fallbackCopy={t('sql.queryFailed')}
                  />
                </div>
              )}

              {history.length > 0 && (
                <div className={historySection}>
                  <h3 className={historyTitle}>{t('sql.history.title')}</h3>
                  {history.map(entry => (
                    <button
                      key={entry}
                      type="button"
                      className={historyItem}
                      title={entry}
                      onClick={() => setQueryText(entry)}
                    >
                      {entry}
                    </button>
                  ))}
                </div>
              )}

              {result !== null && runError === null && <SqlResults result={result} />}
            </main>
          </div>
        )}
      </PageContainer>
    </>
  );
}
