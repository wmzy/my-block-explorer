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
  const action = useDevAction();
  const [formError, setFormError] = useState<string | null>(null);
  const [label, setLabel] = useState('');

  const take = async () => {
    setFormError(null);
    const trimmed = label.trim();
    const accepted = await action.run(
      () => takeSnapshot(chainId, trimmed === '' ? undefined : trimmed),
      snapshot => `Snapshot “${snapshot.label}” taken (id ${snapshot.id})`,
      onListChanged,
    );
    if (accepted) setLabel('');
  };

  const revert = (snapshot: DevSnapshot) => {
    const name = snapshot.label === '' ? snapshot.id : snapshot.label;
    askConfirm({
      title: 'Revert snapshot',
      body: `Revert the node to snapshot “${name}”? Blocks mined and state changed after it was taken are discarded on the node. The snapshot records kept in this browser are not rolled back.`,
      confirmLabel: 'Revert snapshot',
      action: async () => {
        await action.run(
          () => revertSnapshot(chainId, snapshot.id),
          () => `Reverted the node to snapshot “${name}”`,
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
      title="Snapshots"
      description="Snapshot ids are kept in THIS BROWSER only — the node does not return a snapshot list, so another browser cannot see or revert them."
    >
      <FormError message={formError} />

      <div className={formRow}>
        <DevField
          label="Snapshot label (optional)"
          placeholder="before-upgrade"
          value={label}
          onChange={e => setLabel(e.target.value)}
          data-testid="dev-snapshot-label"
        />
        <Button data-testid="dev-take-snapshot" disabled={action.busy} onClick={() => void take()}>
          Take snapshot
        </Button>
      </div>

      <div className={section}>
        <h3 className={sectionTitle}>Recorded in this browser</h3>
        {readError !== null && (
          <div
            role="alert"
            data-testid="dev-snapshot-error"
            className={cx(noticeBoxError, feedback)}
          >
            Snapshot records could not be read from this browser&apos;s storage — {readError}
          </div>
        )}
        <ul className={rowList}>
          {snapshots.length === 0 && (
            <li className={muted}>No snapshots recorded in this browser for this chain yet.</li>
          )}
          {snapshots.map(snapshot => (
            <li
              key={`${snapshot.id}-${snapshot.createdAt}`}
              className={rowItem}
              data-testid="dev-snapshot-row"
            >
              <span className={grow}>
                {snapshot.label === '' ? '(unlabelled)' : snapshot.label}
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
                Revert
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
