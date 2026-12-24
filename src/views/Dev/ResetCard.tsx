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

type ResetCardProps = {
  chainId: number;
  kind: DevNodeKind;
  askConfirm: ConfirmRequester;
  onResetDone: () => Promise<void>;
};

export function ResetCard({ chainId, kind, askConfirm, onResetDone }: ResetCardProps) {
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
      title: 'Reset the dev node',
      body:
        fork === undefined
          ? 'This resets the node to genesis: every block, transaction and account change on it is discarded. This explorer also drops its cached contract sources, storage layouts and browse cache for this chain.'
          : `This resets the node to a fresh fork of ${fork}: every block, transaction and account change on the current node is discarded. This explorer also drops its cached contract sources, storage layouts and browse cache for this chain.`,
      confirmLabel: 'Reset node',
      action: async () => {
        const accepted = await action.run(
          () => resetNode(chainId, kind, fork),
          outcome =>
            outcome.newHead === 0
              ? 'Node reset to genesis (head #0)'
              : `Node reset — new head #${outcome.newHead}`,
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
      title="Reset node"
      description="Wipes the node's state back to genesis, or to a fresh fork when a URL is given."
    >
      <FormError message={formError} />

      <div className={formRow}>
        <DevField
          label="Fork URL (optional)"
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
          Reset node
        </Button>
      </div>

      {result !== null && (
        <div className={cx(noticeBoxOk, feedback)} data-testid="dev-reset-result">
          <div>
            {result.newHead === 0
              ? 'Node reset to genesis — head is now #0.'
              : `Node reset — head is now #${result.newHead}.`}
          </div>
          {result.cleared === null ? (
            <div>This explorer did not report cleared cache counts for the chain.</div>
          ) : (
            <div>
              Cleared from this explorer: {result.cleared.contractSources} contract source(s),{' '}
              {result.cleared.storageLayouts} storage layout(s), {result.cleared.blocks} cached
              block(s), {result.cleared.transactions} cached transaction(s).
            </div>
          )}
          {result.clearError !== null && (
            <div role="alert" data-testid="dev-reset-warning">
              The node was reset, but clearing this explorer&apos;s cached data for the chain
              failed: {result.clearError}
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
