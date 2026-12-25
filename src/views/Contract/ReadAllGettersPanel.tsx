import { css, cx } from '@linaria/core';
import type { EnhancedContractFunction } from '@/util/contractAbi';
import type { GetterReadItem } from '@/util/readAllGetters';
import { formatResultWithLinks } from '@/components/ui/addressTypeDetection';
import { cardStyles, primaryActionButton, verifySubmitLayout } from './styles';
import { t, tPlural, useLocale } from '@/i18n';

export type ReadAllGettersState =
  | { phase: 'idle' }
  | { phase: 'loading'; count: number }
  | {
    phase: 'done';
    mode: 'multicall' | 'individual';
    requestCount: number;
    blockLabel: string;
    items: readonly GetterReadItem[];
  }
  | { phase: 'error'; message: string };

const panelStyles = css`
  margin-bottom: 20px;
  padding: 16px 20px;

  h3 {
    margin: 0 0 4px 0;
    font-size: 16px;
    color: var(--haze-color-text);
  }

  @media (max-width: 768px) {
    padding: 14px;
  }
`;

const headerRowStyles = css`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
`;

const headerTextStyles = css`
  min-width: 0;
  flex: 1 1 260px;
`;

const hintStyles = css`
  font-size: 13px;
  color: var(--haze-color-text-muted);
`;

const resultsStyles = css`
  margin-top: 14px;
  border-top: 1px solid var(--haze-color-border);
  padding-top: 10px;
`;

const metaStyles = css`
  font-size: 12px;
  color: var(--haze-color-text-muted);
  margin-bottom: 8px;
  overflow-wrap: anywhere;
`;

const staleStyles = css`
  display: block;
  margin-top: 4px;
  color: var(--haze-color-warning);
`;

const rowStyles = css`
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--haze-color-border-subtle, var(--haze-color-border));
  font-size: 13px;

  &:last-child {
    border-bottom: none;
  }
`;

const nameStyles = css`
  flex: 0 0 auto;
  min-width: 0;
  font-family:
    'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
  font-weight: 600;
  color: var(--haze-color-text);
  overflow-wrap: anywhere;
`;

const valueStyles = css`
  flex: 1 1 160px;
  min-width: 0;
  font-family:
    'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
  color: var(--haze-color-success);
  overflow-wrap: anywhere;
  word-break: break-all;
`;

const errorStyles = css`
  flex: 1 1 160px;
  min-width: 0;
  color: var(--haze-color-danger);
  overflow-wrap: anywhere;
`;

const errorBoxStyles = css`
  margin-top: 12px;
  padding: 8px 12px;
  border-radius: 4px;
  background: var(--haze-color-danger-subtle);
  color: var(--haze-color-danger);
  font-size: 13px;
`;

const retryButtonStyles = css`
  margin-left: 8px;
  padding: 2px 10px;
  font-size: 12px;
  border-radius: 4px;
  border: 1px solid var(--haze-color-danger);
  background: transparent;
  color: var(--haze-color-danger);
  cursor: pointer;
`;

function modeLine(state: Extract<ReadAllGettersState, { phase: 'done' }>): string {
  if (state.requestCount === 0) return t('contractInteract.readAll.modeNoNode');
  if (state.mode === 'multicall') {
    return tPlural('contractInteract.readAll.modeMulticall', state.requestCount);
  }
  return tPlural('contractInteract.readAll.modeIndividual', state.requestCount);
}

export function ReadAllGettersPanel({
  getters,
  state,
  onReadAll,
  chainId,
  blockLabel,
}: {
  getters: readonly EnhancedContractFunction[];
  state: ReadAllGettersState;
  onReadAll: () => void;
  chainId: number;
  blockLabel: string;
}) {
  useLocale();
  if (getters.length === 0) return null;

  const loading = state.phase === 'loading';
  const done = state.phase === 'done' ? state : null;
  const failedCount = done
    ? done.items.filter(item => item.outcome.status === 'failure').length
    : 0;
  const mode = done === null ? '' : modeLine(done);

  return (
    <div className={cx(cardStyles, panelStyles)} data-testid="read-all-getters-panel">
      <div className={headerRowStyles}>
        <div className={headerTextStyles}>
          <h3>{t('contractInteract.readAll.title')}</h3>
          <div className={hintStyles}>{tPlural('contractInteract.readAll.hint', getters.length)}</div>
        </div>
        <button
          type="button"
          className={cx(primaryActionButton, verifySubmitLayout)}
          data-testid="read-all-getters-button"
          onClick={onReadAll}
          disabled={loading}
        >
          {loading && state.phase === 'loading'
            ? tPlural('contractInteract.readAll.reading', state.count)
            : t('contractInteract.readAll.button', { count: getters.length })}
        </button>
      </div>

      {state.phase === 'error' && (
        <div role="alert" className={errorBoxStyles} data-testid="read-all-getters-error">
          {t('contractInteract.readAll.failed', { message: state.message })}
          <button
            type="button"
            className={retryButtonStyles}
            data-testid="read-all-getters-retry"
            onClick={onReadAll}
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      {done !== null && (
        <div className={resultsStyles} data-testid="read-all-getters-results">
          <div className={metaStyles} data-testid="read-all-getters-meta">
            {failedCount > 0
              ? t('contractInteract.readAll.metaFailed', {
                  mode,
                  block: done.blockLabel,
                  failed: failedCount,
                })
              : t('contractInteract.readAll.metaBlock', { mode, block: done.blockLabel })}
            {done.blockLabel !== blockLabel && (
              <span className={staleStyles} data-testid="read-all-getters-stale">
                {t('contractInteract.readAll.stale', {
                  doneBlock: done.blockLabel,
                  currentBlock: blockLabel,
                })}
              </span>
            )}
          </div>
          {done.items.map(item => (
            <div
              key={`${item.func.name}:${item.func.selector ?? ''}`}
              className={rowStyles}
              data-testid="read-all-getters-row"
              data-status={item.outcome.status}
            >
              <span className={nameStyles}>{item.func.name}()</span>
              {item.outcome.status === 'success' ? (
                <span className={valueStyles} data-testid="read-all-getters-row-value">
                  {formatResultWithLinks(item.outcome.value, {
                    chainId,
                    outputs: item.func.outputs,
                  })}
                </span>
              ) : (
                <span className={errorStyles} data-testid="read-all-getters-row-error">
                  {item.outcome.reason}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
