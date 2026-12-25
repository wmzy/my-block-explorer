import { useState } from 'react';
import { cx } from '@linaria/core';
import { Button } from '@/components/ui/Button';
import { getChainSymbol } from '@/config/chains';
import {
  impersonateAccount,
  setAccountBalance,
  setAccountCode,
  setAccountNonce,
  setAccountStorage,
  stopImpersonatingAccount,
  type DevAccount,
  type DevNodeKind,
} from '@/services/devNode';
import { badgeWarn } from '@/views/Contract/styles';
import {
  formatNativeBalance,
  parseAddressInput,
  parseHexInput,
  parseIntegerInput,
  parseNativeAmount,
  parseStorageWord,
} from './devForm';
import { ActionFeedback, DevCard, DevField, DevTextArea, FormError } from './parts';
import {
  badge,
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

type AccountsCardProps = {
  chainId: number;
  kind: DevNodeKind;
  accounts: DevAccount[] | null;
  refreshing: boolean;
  onRefresh: () => void;
  onAccountsChanged: () => Promise<void>;
};

export function AccountsCard({
  chainId,
  kind,
  accounts,
  refreshing,
  onRefresh,
  onAccountsChanged,
}: AccountsCardProps) {
  useLocale();
  const action = useDevAction();
  const { run } = action;
  const [formError, setFormError] = useState<string | null>(null);
  const [impersonateText, setImpersonateText] = useState('');
  const [balanceAddress, setBalanceAddress] = useState('');
  const [balanceAmount, setBalanceAmount] = useState('');
  const [nonceAddress, setNonceAddress] = useState('');
  const [nonceText, setNonceText] = useState('');
  const [codeAddress, setCodeAddress] = useState('');
  const [codeText, setCodeText] = useState('');
  const [storageAddress, setStorageAddress] = useState('');
  const [storageSlot, setStorageSlot] = useState('');
  const [storageValue, setStorageValue] = useState('');

  const symbol = getChainSymbol(chainId);

  const stopImpersonating = async (address: `0x${string}`) => {
    setFormError(null);
    await run(
      () => stopImpersonatingAccount(chainId, kind, address),
      () => t('dev.accounts.result.stoppedImpersonating', { address }),
      onAccountsChanged,
    );
  };

  const impersonate = async () => {
    const parsed = parseAddressInput(impersonateText);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    const accepted = await run(
      () => impersonateAccount(chainId, kind, parsed.value),
      () => t('dev.accounts.result.nowImpersonating', { address: parsed.value }),
      onAccountsChanged,
    );
    if (accepted) setImpersonateText('');
  };

  const applyBalance = async () => {
    const address = parseAddressInput(balanceAddress);
    if (!address.ok) {
      setFormError(address.reason);
      return;
    }
    const amount = parseNativeAmount(balanceAmount, chainId);
    if (!amount.ok) {
      setFormError(amount.reason);
      return;
    }
    setFormError(null);
    await run(
      () => setAccountBalance(chainId, kind, address.value, amount.value),
      () =>
        t('dev.accounts.result.balanceSet', {
          address: address.value,
          wei: amount.value.toString(),
          native: formatNativeBalance(amount.value, chainId),
        }),
      onAccountsChanged,
    );
  };

  const applyNonce = async () => {
    const address = parseAddressInput(nonceAddress);
    if (!address.ok) {
      setFormError(address.reason);
      return;
    }
    const nonce = parseIntegerInput(nonceText, t('dev.label.nonce'), 0);
    if (!nonce.ok) {
      setFormError(nonce.reason);
      return;
    }
    setFormError(null);
    await run(
      () => setAccountNonce(chainId, kind, address.value, nonce.value),
      () =>
        t('dev.accounts.result.nonceSet', {
          address: address.value,
          nonce: nonce.value,
        }),
      onAccountsChanged,
    );
  };

  const applyCode = async () => {
    const address = parseAddressInput(codeAddress);
    if (!address.ok) {
      setFormError(address.reason);
      return;
    }
    const code = parseHexInput(codeText, t('dev.label.code'), null);
    if (!code.ok) {
      setFormError(code.reason);
      return;
    }
    setFormError(null);
    await run(
      () => setAccountCode(chainId, kind, address.value, code.value),
      () =>
        code.value === '0x'
          ? t('dev.accounts.result.codeCleared', { address: address.value })
          : t('dev.accounts.result.codeSet', {
              address: address.value,
              code: code.value,
            }),
      onAccountsChanged,
    );
  };

  const applyStorage = async () => {
    const address = parseAddressInput(storageAddress);
    if (!address.ok) {
      setFormError(address.reason);
      return;
    }
    const slot = parseStorageWord(storageSlot, t('dev.label.slot'));
    if (!slot.ok) {
      setFormError(slot.reason);
      return;
    }
    const value = parseStorageWord(storageValue, t('dev.label.value'));
    if (!value.ok) {
      setFormError(value.reason);
      return;
    }
    setFormError(null);
    await run(
      () => setAccountStorage(chainId, kind, address.value, slot.value, value.value),
      () =>
        t('dev.accounts.result.storageSet', {
          slot: slot.value,
          address: address.value,
          value: value.value,
        }),
      onAccountsChanged,
    );
  };

  const refreshButton = (
    <Button
      data-testid="dev-refresh"
      variant="secondary"
      size="sm"
      loading={refreshing}
      onClick={onRefresh}
    >
      {t('dev.action.refresh')}
    </Button>
  );

  return (
    <DevCard
      testId="dev-accounts-card"
      title={t('dev.accounts.title')}
      description={t('dev.accounts.description')}
      actions={refreshButton}
    >
      <FormError message={formError} />

      <ul className={rowList}>
        {accounts === null && <li className={muted}>{t('dev.accounts.loading')}</li>}
        {accounts !== null && accounts.length === 0 && (
          <li className={muted}>{t('dev.accounts.empty')}</li>
        )}
        {accounts?.map(account => (
          <li key={account.address} className={rowItem} data-testid="dev-account-row">
            <span className={cx(mono, grow)} title={account.address}>
              {account.address}
            </span>
            <span className={mono} title={`${account.balanceWei.toString()} wei`}>
              {formatNativeBalance(account.balanceWei, chainId)}
            </span>
            <span className={muted}>
              {t('dev.row.nonce', { nonce: account.nonce })}
            </span>
            <span className={muted}>
              {account.codeSize === 0
                ? t('dev.accounts.noCode')
                : t('dev.accounts.codeSize', { bytes: account.codeSize })}
            </span>
            {account.impersonated && (
              <span className={cx(badgeWarn, badge)}>{t('dev.accounts.impersonated')}</span>
            )}
            {account.impersonated && (
              <Button
                data-testid="dev-stop-impersonate"
                variant="secondary"
                size="sm"
                disabled={action.busy}
                onClick={() => void stopImpersonating(account.address)}
              >
                {t('dev.accounts.stop')}
              </Button>
            )}
          </li>
        ))}
      </ul>

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.accounts.section.impersonate')}</h3>
        <div className={formRow}>
          <DevField
            label={t('dev.field.address')}
            placeholder="0x…"
            value={impersonateText}
            onChange={e => setImpersonateText(e.target.value)}
            data-testid="dev-impersonate-input"
          />
          <Button
            data-testid="dev-impersonate-button"
            disabled={action.busy}
            onClick={() => void impersonate()}
          >
            {t('dev.accounts.impersonateButton')}
          </Button>
        </div>
      </div>

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.accounts.section.setBalance')}</h3>
        <div className={formRow}>
          <DevField
            label={t('dev.field.address')}
            placeholder="0x…"
            value={balanceAddress}
            onChange={e => setBalanceAddress(e.target.value)}
            data-testid="dev-balance-address"
          />
          <DevField
            label={t('dev.accounts.amountLabel', { symbol })}
            hint={t('dev.accounts.amountHint')}
            value={balanceAmount}
            onChange={e => setBalanceAmount(e.target.value)}
            data-testid="dev-balance-amount"
          />
          <Button
            data-testid="dev-set-balance"
            disabled={action.busy}
            onClick={() => void applyBalance()}
          >
            {t('dev.accounts.setBalanceButton')}
          </Button>
        </div>
      </div>

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.accounts.section.setNonce')}</h3>
        <div className={formRow}>
          <DevField
            label={t('dev.field.address')}
            placeholder="0x…"
            value={nonceAddress}
            onChange={e => setNonceAddress(e.target.value)}
            data-testid="dev-nonce-address"
          />
          <DevField
            label={t('dev.label.nonce')}
            inputMode="numeric"
            value={nonceText}
            onChange={e => setNonceText(e.target.value)}
            data-testid="dev-nonce-value"
          />
          <Button
            data-testid="dev-set-nonce"
            disabled={action.busy}
            onClick={() => void applyNonce()}
          >
            {t('dev.accounts.setNonceButton')}
          </Button>
        </div>
      </div>

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.accounts.section.setCode')}</h3>
        <div className={formRow}>
          <DevField
            label={t('dev.field.address')}
            placeholder="0x…"
            value={codeAddress}
            onChange={e => setCodeAddress(e.target.value)}
            data-testid="dev-code-address"
          />
          <DevTextArea
            label={t('dev.accounts.codeLabel')}
            spellCheck={false}
            value={codeText}
            onChange={e => setCodeText(e.target.value)}
            data-testid="dev-code-value"
          />
          <Button
            data-testid="dev-set-code"
            disabled={action.busy}
            onClick={() => void applyCode()}
          >
            {t('dev.accounts.setCodeButton')}
          </Button>
        </div>
      </div>

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.accounts.section.setStorage')}</h3>
        <div className={formRow}>
          <DevField
            label={t('dev.field.address')}
            placeholder="0x…"
            value={storageAddress}
            onChange={e => setStorageAddress(e.target.value)}
            data-testid="dev-storage-address"
          />
          <DevField
            label={t('dev.accounts.slotLabel')}
            placeholder="0x…"
            value={storageSlot}
            onChange={e => setStorageSlot(e.target.value)}
            data-testid="dev-storage-slot"
          />
          <DevField
            label={t('dev.accounts.valueFieldLabel')}
            placeholder="0x…"
            value={storageValue}
            onChange={e => setStorageValue(e.target.value)}
            data-testid="dev-storage-value"
          />
          <Button
            data-testid="dev-set-storage"
            disabled={action.busy}
            onClick={() => void applyStorage()}
          >
            {t('dev.accounts.setStorageButton')}
          </Button>
        </div>
      </div>

      <ActionFeedback
        action={action}
        resultTestId="dev-accounts-result"
        errorTestId="dev-accounts-error"
      />
    </DevCard>
  );
}
