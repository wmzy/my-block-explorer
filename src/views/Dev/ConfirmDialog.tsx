import { useState } from 'react';
import { Dialog } from 'haze-ui';
import { useControl } from 'react-use-control';
import { Button } from '@/components/ui/Button';
import { confirmActions, confirmBody } from './styles';
import { t, useLocale } from '@/i18n';

// A destructive console step (revert a snapshot, drop a transaction, reset the node) is
// confirmed here first. `action` runs only after the user confirms and never throws — the
// owning card reports the node's answer or its exact error.
export type ConfirmRequest = {
  title: string;
  body: string;
  confirmLabel: string;
  action: () => Promise<void>;
};

export type ConfirmRequester = (request: ConfirmRequest) => void;

// The owner mounts this only while a request is pending, so the dialog opens on mount
// (initial `true`) and closes by unmounting — the Control keeps `open` live (AGENTS.md 11).
export function ConfirmDialog({
  request,
  onClose,
}: {
  request: ConfirmRequest;
  onClose: () => void;
}) {
  useLocale();
  const [, , openControl] = useControl(true);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      await request.action();
    } finally {
      onClose();
    }
  };

  return (
    <Dialog open={openControl} onClose={onClose} title={request.title}>
      <p className={confirmBody}>{request.body}</p>
      <div className={confirmActions}>
        <Button
          variant="danger"
          data-testid="dev-confirm-dialog-action"
          loading={busy}
          onClick={() => void confirm()}
        >
          {request.confirmLabel}
        </Button>
        <Button
          variant="secondary"
          data-testid="dev-confirm-cancel"
          disabled={busy}
          onClick={onClose}
        >
          {t('dev.action.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}
