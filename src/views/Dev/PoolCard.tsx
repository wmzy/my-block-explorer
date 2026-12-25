import { useState } from 'react';
import { cx } from '@linaria/core';
import { Button } from '@/components/ui/Button';
import {
  dropTransaction,
  replaceTransaction,
  type DevNodeKind,
  type DevPoolResult,
  type DevPoolTx,
} from '@/services/devNode';
import { formatAddress, formatHash } from '@/util/format';
import { noticeBoxError } from '@/views/Contract/styles';
import type { ConfirmRequester } from './ConfirmDialog';
import {
  bumpFee,
  formatNativeBalance,
  parseHashInput,
  parseIntegerInput,
  parseWeiAmount,
  type Hex,
} from './devForm';
import { ActionFeedback, DevCard, DevField, FormError } from './parts';
import {
  feedback,
  formRow,
  grow,
  inlineForm,
  mono,
  muted,
  rowItem,
  rowList,
  section,
  sectionTitle,
} from './styles';
import { useDevAction } from './useDevAction';
import { t, useLocale } from '@/i18n';

type PoolCardProps = {
  chainId: number;
  kind: DevNodeKind;
  pool: DevPoolResult | null;
  poolLoaded: boolean;
  poolError: string | null;
  onLoad: () => Promise<void>;
  askConfirm: ConfirmRequester;
};

type ReplaceDraft = {
  tx: DevPoolTx;
  nonce: string;
  maxFee: string;
  maxPriority: string;
};

const openReplaceDraft = (tx: DevPoolTx): ReplaceDraft => ({
  tx,
  nonce: tx.nonce.toString(),
  maxFee:
    tx.maxFeePerGas !== undefined
      ? bumpFee(tx.maxFeePerGas).toString()
      : tx.gasPrice !== undefined
        ? bumpFee(tx.gasPrice).toString()
        : '',
  maxPriority:
    tx.maxPriorityFeePerGas === undefined ? '' : bumpFee(tx.maxPriorityFeePerGas).toString(),
});

export function PoolCard({
  chainId,
  kind,
  pool,
  poolLoaded,
  poolError,
  onLoad,
  askConfirm,
}: PoolCardProps) {
  useLocale();
  const action = useDevAction();
  const [formError, setFormError] = useState<string | null>(null);
  const [dropHash, setDropHash] = useState('');
  const [draft, setDraft] = useState<ReplaceDraft | null>(null);

  const drop = (tx: DevPoolTx) => {
    const short = formatHash(tx.hash, 10);
    askConfirm({
      title: t('dev.pool.drop.title'),
      body: t('dev.pool.drop.bodyWithNonce', { short, nonce: tx.nonce }),
      confirmLabel: t('dev.pool.drop.confirm'),
      action: async () => {
        await action.run(
          () => dropTransaction(chainId, kind, tx.hash),
          () => t('dev.pool.result.dropped', { short }),
          onLoad,
        );
      },
    });
  };

  const dropByHash = () => {
    const parsed = parseHashInput(dropHash);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    const hash = parsed.value;
    const short = formatHash(hash, 10);
    askConfirm({
      title: t('dev.pool.drop.title'),
      body: t('dev.pool.drop.body', { short }),
      confirmLabel: t('dev.pool.drop.confirm'),
      action: async () => {
        const accepted = await action.run(
          () => dropTransaction(chainId, kind, hash),
          () => t('dev.pool.result.dropped', { short }),
          onLoad,
        );
        if (accepted) setDropHash('');
      },
    });
  };

  const submitReplace = async () => {
    if (draft === null) return;
    const nonce = parseIntegerInput(draft.nonce, t('dev.label.nonce'), 0);
    if (!nonce.ok) {
      setFormError(nonce.reason);
      return;
    }
    const maxFee =
      draft.maxFee.trim() === ''
        ? null
        : parseWeiAmount(draft.maxFee, t('dev.label.maxFeePerGas'));
    if (maxFee !== null && !maxFee.ok) {
      setFormError(maxFee.reason);
      return;
    }
    const maxPriority =
      draft.maxPriority.trim() === ''
        ? null
        : parseWeiAmount(draft.maxPriority, t('dev.label.maxPriorityFeePerGas'));
    if (maxPriority !== null && !maxPriority.ok) {
      setFormError(maxPriority.reason);
      return;
    }
    if (maxFee === null && maxPriority === null) {
      setFormError(t('dev.pool.error.noFeeBump'));
      return;
    }
    setFormError(null);
    const { tx } = draft;
    const short = formatHash(tx.hash, 10);
    const accepted = await action.run(
      () =>
        replaceTransaction(chainId, kind, {
          from: tx.from as Hex,
          to: tx.to ?? '',
          data: tx.data,
          valueWei: tx.valueWei,
          gas: tx.gas,
          nonce: nonce.value,
          ...(maxFee === null ? {} : { maxFeePerGas: maxFee.value }),
          ...(maxPriority === null ? {} : { maxPriorityFeePerGas: maxPriority.value }),
        }),
      txHash =>
        t('dev.pool.result.replaced', {
          short,
          txHash: formatHash(txHash, 10),
          nonce: nonce.value,
        }),
      onLoad,
    );
    if (accepted) setDraft(null);
  };

  const transactions = pool?.transactions ?? [];

  const refreshButton = (
    <Button
      data-testid="dev-pool-refresh"
      variant="secondary"
      size="sm"
      loading={action.busy}
      onClick={() => void onLoad()}
    >
      {t('dev.pool.refresh')}
    </Button>
  );

  return (
    <DevCard
      testId="dev-pool-card"
      title={t('dev.pool.title')}
      description={t('dev.pool.description')}
      actions={refreshButton}
    >
      <FormError message={formError} />

      {poolLoaded && poolError !== null && (
        <div
          role="alert"
          data-testid="dev-pool-load-error"
          className={cx(noticeBoxError, feedback)}
        >
          {t('dev.pool.loadError', { error: poolError })}
        </div>
      )}

      {!poolLoaded && poolError === null && (
        <div className={muted}>{t('dev.pool.notLoaded')}</div>
      )}

      {pool !== null && pool.supported === false && (
        <div
          role="status"
          data-testid="dev-pool-unsupported"
          className={cx(noticeBoxError, feedback)}
        >
          {pool.reason === undefined
            ? t('dev.pool.unsupported')
            : t('dev.pool.unsupportedWithReason', { reason: pool.reason })}
        </div>
      )}

      {pool !== null && pool.supported && transactions.length === 0 && (
        <div className={muted}>{t('dev.pool.empty')}</div>
      )}

      {pool !== null && pool.supported && transactions.length > 0 && (
        <ul className={rowList}>
          {transactions.map(tx => (
            <li key={tx.hash} className={rowItem} data-testid="dev-pool-row">
              <span className={mono} title={tx.hash}>
                {formatHash(tx.hash, 10)}
              </span>
              <span className={cx(mono, grow)}>
                {formatAddress(tx.from, 6)} →{' '}
                {tx.to === null
                  ? t('dev.pool.contractCreation')
                  : formatAddress(tx.to, 6)}
              </span>
              <span className={muted}>{t('dev.row.nonce', { nonce: tx.nonce })}</span>
              <span className={mono}>{formatNativeBalance(tx.valueWei, chainId)}</span>
              <span className={muted}>{tx.status}</span>
              <Button
                data-testid="dev-drop-tx"
                variant="secondary"
                size="sm"
                disabled={action.busy}
                onClick={() => drop(tx)}
              >
                {t('dev.pool.dropButton')}
              </Button>
              {tx.to !== null && (
                <Button
                  data-testid="dev-replace-tx"
                  variant="outline"
                  size="sm"
                  disabled={action.busy}
                  onClick={() => {
                    setFormError(null);
                    setDraft(openReplaceDraft(tx));
                  }}
                >
                  {t('dev.pool.replaceButton')}
                </Button>
              )}
              {tx.to === null && (
                <span className={muted}>{t('dev.pool.replaceNotOffered')}</span>
              )}
              {draft !== null && draft.tx.hash === tx.hash && (
                <div className={inlineForm} data-testid="dev-replace-form">
                  {tx.maxFeePerGas === undefined && tx.gasPrice !== undefined && (
                    <div className={muted} data-testid="dev-replace-legacy-note">
                      {t('dev.pool.legacyNote', { gasPrice: tx.gasPrice.toString() })}
                    </div>
                  )}
                  <div className={formRow}>
                    <DevField
                      label={t('dev.pool.nonceFixed')}
                      readOnly
                      value={draft.nonce}
                      onChange={() => undefined}
                      data-testid="dev-replace-nonce"
                    />
                    <DevField
                      label={t('dev.pool.maxFeeLabel')}
                      inputMode="numeric"
                      value={draft.maxFee}
                      onChange={e => setDraft({ ...draft, maxFee: e.target.value })}
                      data-testid="dev-replace-max-fee"
                    />
                    <DevField
                      label={t('dev.pool.maxPriorityLabel')}
                      inputMode="numeric"
                      value={draft.maxPriority}
                      onChange={e => setDraft({ ...draft, maxPriority: e.target.value })}
                      data-testid="dev-replace-max-priority"
                    />
                  </div>
                  <div className={formRow}>
                    <Button
                      data-testid="dev-replace-submit"
                      disabled={action.busy}
                      onClick={() => void submitReplace()}
                    >
                      {t('dev.pool.sendReplacement')}
                    </Button>
                    <Button
                      data-testid="dev-replace-cancel"
                      variant="secondary"
                      disabled={action.busy}
                      onClick={() => setDraft(null)}
                    >
                      {t('dev.action.cancel')}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.pool.dropByHashSection')}</h3>
        <div className={formRow}>
          <DevField
            label={t('dev.pool.hashLabel')}
            placeholder="0x…"
            value={dropHash}
            onChange={e => setDropHash(e.target.value)}
            data-testid="dev-drop-hash"
          />
          <Button
            data-testid="dev-drop-hash-button"
            variant="secondary"
            disabled={action.busy}
            onClick={dropByHash}
          >
            {t('dev.pool.dropByHashButton')}
          </Button>
        </div>
      </div>

      <ActionFeedback action={action} resultTestId="dev-pool-result" errorTestId="dev-pool-error" />
    </DevCard>
  );
}
