import { useState } from 'react';
import { cx } from '@linaria/core';
import { Button } from '@/components/ui/Button';
import { revertSnapshot, takeSnapshot, type DevSnapshot } from '@/services/devNode';
import { formatDateTime, formatHash } from '@/util/format';
import { noticeBoxError } from '@/views/Contract/styles';
import type { ConfirmRequester } from './ConfirmDialog';
import { ActionFeedback, DevCard, DevField, FormError } from './parts';
import {
  feedback,
  formRow,
  grow,
  mono,
  muted,
  rowItem,
  rowList,
  section,
  sectionTitle,
} from './styles';
import { useDevAction } from './useDevAction';
import { t, useLocale } from '@/i18n';

type SnapshotsCardProps = {
  chainId: number;
  snapshots: DevSnapshot[];
  readError: string | null;
  onListChanged: () => void;
  onReverted: () => void;
  askConfirm: ConfirmRequester;
};

export function SnapshotsCard({
  chainId,
  snapshots,
  readError,
  onListChanged,
  onReverted,
  askConfirm,
}: SnapshotsCardProps) {
  useLocale();
  const action = useDevAction();
  const [formError, setFormError] = useState<string | null>(null);
  const [label, setLabel] = useState('');

  const take = async () => {
    setFormError(null);
    const trimmed = label.trim();
    const accepted = await action.run(
      () => takeSnapshot(chainId, trimmed === '' ? undefined : trimmed),
      snapshot =>
        t('dev.snapshots.result.taken', { label: snapshot.label, id: snapshot.id }),
      onListChanged,
    );
    if (accepted) setLabel('');
  };

  const revert = (snapshot: DevSnapshot) => {
    const name = snapshot.label === '' ? snapshot.id : snapshot.label;
    askConfirm({
      title: t('dev.snapshots.revert.title'),
      body: t('dev.snapshots.revert.body', { name }),
      confirmLabel: t('dev.snapshots.revert.confirm'),
      action: async () => {
        await action.run(
          () => revertSnapshot(chainId, snapshot.id),
          () => t('dev.snapshots.result.reverted', { name }),
          () => {
            onListChanged();
            onReverted();
          },
        );
      },
    });
  };

  return (
    <DevCard
      testId="dev-snapshots-card"
      title={t('dev.snapshots.title')}
      description={t('dev.snapshots.description')}
    >
      <FormError message={formError} />

      <div className={formRow}>
        <DevField
          label={t('dev.snapshots.label')}
          placeholder="before-upgrade"
          value={label}
          onChange={e => setLabel(e.target.value)}
          data-testid="dev-snapshot-label"
        />
        <Button data-testid="dev-take-snapshot" disabled={action.busy} onClick={() => void take()}>
          {t('dev.snapshots.take')}
        </Button>
      </div>

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.snapshots.recorded')}</h3>
        {readError !== null && (
          <div
            role="alert"
            data-testid="dev-snapshot-error"
            className={cx(noticeBoxError, feedback)}
          >
            {t('dev.snapshots.readError', { error: readError })}
          </div>
        )}
        <ul className={rowList}>
          {snapshots.length === 0 && (
            <li className={muted}>{t('dev.snapshots.empty')}</li>
          )}
          {snapshots.map(snapshot => (
            <li
              key={`${snapshot.id}-${snapshot.createdAt}`}
              className={rowItem}
              data-testid="dev-snapshot-row"
            >
              <span className={grow}>
                {snapshot.label === '' ? t('dev.snapshots.unlabelled') : snapshot.label}
              </span>
              <span className={cx(mono, grow)} title={snapshot.id}>
                {formatHash(snapshot.id, 10)}
              </span>
              <span className={muted}>{formatDateTime(snapshot.createdAt)}</span>
              <Button
                data-testid="dev-revert-snapshot"
                variant="secondary"
                size="sm"
                disabled={action.busy}
                onClick={() => revert(snapshot)}
              >
                {t('dev.snapshots.revertButton')}
              </Button>
            </li>
          ))}
        </ul>
      </div>

      <ActionFeedback
        action={action}
        resultTestId="dev-snapshot-result"
        errorTestId="dev-snapshot-error-action"
      />
    </DevCard>
  );
}
