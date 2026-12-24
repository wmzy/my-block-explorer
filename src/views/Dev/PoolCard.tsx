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
  const action = useDevAction();
  const [formError, setFormError] = useState<string | null>(null);
  const [dropHash, setDropHash] = useState('');
  const [draft, setDraft] = useState<ReplaceDraft | null>(null);

  const drop = (tx: DevPoolTx) => {
    const short = formatHash(tx.hash, 10);
    askConfirm({
      title: 'Drop pending transaction',
      body: `Remove ${short} (nonce ${tx.nonce}) from the node's pool? The sender can rebroadcast it — nothing is cancelled on chain.`,
      confirmLabel: 'Drop transaction',
      action: async () => {
        await action.run(
          () => dropTransaction(chainId, kind, tx.hash),
          () => `Dropped ${short} from the pool`,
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
      title: 'Drop pending transaction',
      body: `Remove ${short} from the node's pool? The sender can rebroadcast it — nothing is cancelled on chain.`,
      confirmLabel: 'Drop transaction',
      action: async () => {
        const accepted = await action.run(
          () => dropTransaction(chainId, kind, hash),
          () => `Dropped ${short} from the pool`,
          onLoad,
        );
        if (accepted) setDropHash('');
      },
    });
  };

  const submitReplace = async () => {
    if (draft === null) return;
    const nonce = parseIntegerInput(draft.nonce, 'Nonce', 0);
    if (!nonce.ok) {
      setFormError(nonce.reason);
      return;
    }
    const maxFee =
      draft.maxFee.trim() === '' ? null : parseWeiAmount(draft.maxFee, 'Max fee per gas');
    if (maxFee !== null && !maxFee.ok) {
      setFormError(maxFee.reason);
      return;
    }
    const maxPriority =
      draft.maxPriority.trim() === ''
        ? null
        : parseWeiAmount(draft.maxPriority, 'Max priority fee per gas');
    if (maxPriority !== null && !maxPriority.ok) {
      setFormError(maxPriority.reason);
      return;
    }
    if (maxFee === null && maxPriority === null) {
      setFormError('Enter at least one bumped fee — a replacement has to be priced differently');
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
      txHash => `Replacement for ${short} sent — ${formatHash(txHash, 10)} (nonce ${nonce.value})`,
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
      Refresh pool
    </Button>
  );

  return (
    <DevCard
      testId="dev-pool-card"
      title="Pending pool"
      description="Transactions waiting on the node. Hardhat does not list its pool — drop by hash still works there."
      actions={refreshButton}
    >
      <FormError message={formError} />

      {poolLoaded && poolError !== null && (
        <div
          role="alert"
          data-testid="dev-pool-load-error"
          className={cx(noticeBoxError, feedback)}
        >
          The pending pool could not be read — {poolError}
        </div>
      )}

      {!poolLoaded && poolError === null && <div className={muted}>Pool not loaded yet.</div>}

      {pool !== null && pool.supported === false && (
        <div
          role="status"
          data-testid="dev-pool-unsupported"
          className={cx(noticeBoxError, feedback)}
        >
          This node does not list its pending pool
          {pool.reason === undefined ? '' : ` — ${pool.reason}`}. Drop a transaction by hash below.
        </div>
      )}

      {pool !== null && pool.supported && transactions.length === 0 && (
        <div className={muted}>The pool reports no pending transactions.</div>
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
                {tx.to === null ? 'contract creation' : formatAddress(tx.to, 6)}
              </span>
              <span className={muted}>nonce {tx.nonce}</span>
              <span className={mono}>{formatNativeBalance(tx.valueWei, chainId)}</span>
              <span className={muted}>{tx.status}</span>
              <Button
                data-testid="dev-drop-tx"
                variant="secondary"
                size="sm"
                disabled={action.busy}
                onClick={() => drop(tx)}
              >
                Drop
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
                  Replace
                </Button>
              )}
              {tx.to === null && (
                <span className={muted}>contract creation — replace not offered</span>
              )}
              {draft !== null && draft.tx.hash === tx.hash && (
                <div className={inlineForm} data-testid="dev-replace-form">
                  {tx.maxFeePerGas === undefined && tx.gasPrice !== undefined && (
                    <div className={muted} data-testid="dev-replace-legacy-note">
                      Legacy-priced transaction (gas price {tx.gasPrice.toString()} wei) — the
                      replacement is sent as EIP-1559 with the fees below.
                    </div>
                  )}
                  <div className={formRow}>
                    <DevField
                      label="Nonce (fixed)"
                      readOnly
                      value={draft.nonce}
                      onChange={() => undefined}
                      data-testid="dev-replace-nonce"
                    />
                    <DevField
                      label="Max fee per gas (wei)"
                      inputMode="numeric"
                      value={draft.maxFee}
                      onChange={e => setDraft({ ...draft, maxFee: e.target.value })}
                      data-testid="dev-replace-max-fee"
                    />
                    <DevField
                      label="Max priority fee per gas (wei)"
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
                      Send replacement
                    </Button>
                    <Button
                      data-testid="dev-replace-cancel"
                      variant="secondary"
                      disabled={action.busy}
                      onClick={() => setDraft(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className={section}>
        <h3 className={sectionTitle}>Drop by hash</h3>
        <div className={formRow}>
          <DevField
            label="Transaction hash"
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
            Drop by hash
          </Button>
        </div>
      </div>

      <ActionFeedback action={action} resultTestId="dev-pool-result" errorTestId="dev-pool-error" />
    </DevCard>
  );
}
