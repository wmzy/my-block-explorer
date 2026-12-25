import { useState } from 'react';
import { cx } from '@linaria/core';
import { Button } from '@/components/ui/Button';
import { resetNode, type DevNodeKind, type DevResetResult } from '@/services/devNode';
import { noticeBoxOk } from '@/views/Contract/styles';
import type { ConfirmRequester } from './ConfirmDialog';
import { parseRpcUrlInput } from './devForm';
import { ActionFeedback, DevCard, DevField, FormError } from './parts';
import { feedback, formRow } from './styles';
import { useDevAction } from './useDevAction';
import { t, useLocale } from '@/i18n';

type ResetCardProps = {
  chainId: number;
  kind: DevNodeKind;
  askConfirm: ConfirmRequester;
  onResetDone: () => Promise<void>;
};

export function ResetCard({ chainId, kind, askConfirm, onResetDone }: ResetCardProps) {
  useLocale();
  const action = useDevAction();
  const [formError, setFormError] = useState<string | null>(null);
  const [forkUrl, setForkUrl] = useState('');
  const [result, setResult] = useState<DevResetResult | null>(null);

  const requestReset = () => {
    const parsed = parseRpcUrlInput(forkUrl);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    const fork = parsed.value === '' ? undefined : parsed.value;
    askConfirm({
      title: t('dev.reset.confirmTitle'),
      body:
        fork === undefined
          ? t('dev.reset.bodyGenesis')
          : t('dev.reset.bodyFork', { fork }),
      confirmLabel: t('dev.reset.confirm'),
      action: async () => {
        const accepted = await action.run(
          () => resetNode(chainId, kind, fork),
          outcome =>
            outcome.newHead === 0
              ? t('dev.reset.result.genesis')
              : t('dev.reset.result.newHead', { head: outcome.newHead }),
          async outcome => {
            setResult(outcome);
            await onResetDone();
          },
        );
        if (accepted) setForkUrl('');
      },
    });
  };

  return (
    <DevCard
      testId="dev-reset-card"
      title={t('dev.reset.title')}
      description={t('dev.reset.description')}
    >
      <FormError message={formError} />

      <div className={formRow}>
        <DevField
          label={t('dev.reset.forkUrlLabel')}
          placeholder="https://mainnet.example/rpc"
          value={forkUrl}
          onChange={e => setForkUrl(e.target.value)}
          data-testid="dev-reset-fork-url"
        />
        <Button
          data-testid="dev-reset-button"
          variant="danger"
          disabled={action.busy}
          onClick={requestReset}
        >
          {t('dev.reset.confirm')}
        </Button>
      </div>

      {result !== null && (
        <div className={cx(noticeBoxOk, feedback)} data-testid="dev-reset-result">
          <div>
            {result.newHead === 0
              ? t('dev.reset.done.genesis')
              : t('dev.reset.done.newHead', { head: result.newHead })}
          </div>
          {result.cleared === null ? (
            <div>{t('dev.reset.clearedUnknown')}</div>
          ) : (
            <div>
              {t('dev.reset.cleared', {
                contractSources: result.cleared.contractSources,
                storageLayouts: result.cleared.storageLayouts,
                blocks: result.cleared.blocks,
                transactions: result.cleared.transactions,
              })}
            </div>
          )}
          {result.clearError !== null && (
            <div role="alert" data-testid="dev-reset-warning">
              {t('dev.reset.clearWarning', { error: result.clearError })}
            </div>
          )}
        </div>
      )}

      <ActionFeedback
        action={action}
        resultTestId="dev-reset-action-result"
        errorTestId="dev-reset-error"
      />
    </DevCard>
  );
}
