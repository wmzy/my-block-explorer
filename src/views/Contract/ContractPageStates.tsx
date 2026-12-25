import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { noOnChainCodeCaveat } from '@/components/ui/wrongRouteCopy';
import { t, useLocale } from '@/i18n';
import { cardStyles, noticeBoxWarn, warningActionButton, infoGridStyles } from './styles';

const notAContractLinkStyles = css`
  color: var(--haze-color-primary);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const abiUnlockStyles = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 14px;
`;

const abiUnlockButtonStyles = css`
  padding: 6px 14px;
  font-size: 13px;
  border-radius: 4px;
`;

const abiUnlockActionsStyles = css`
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
`;

export function AbiUnlockHint({
  title,
  message,
  focusLabel,
  onFocusPanel,
  switchLabel,
  onSwitchView,
}: {
  title: string;
  message: string;
  focusLabel?: string;
  onFocusPanel?: () => void;
  switchLabel?: string;
  onSwitchView?: () => void;
}) {
  useLocale();
  return (
    <div className={cardStyles}>
      <h2>{title}</h2>
      <div className={cx(noticeBoxWarn, abiUnlockStyles)}>
        <span>{message}</span>
        <div className={abiUnlockActionsStyles}>
          {onSwitchView && (
            <button
              type="button"
              className={cx(warningActionButton, abiUnlockButtonStyles)}
              onClick={onSwitchView}
            >
              {switchLabel ?? t('contract.unlock.switchToProxy')}
            </button>
          )}
          {onFocusPanel && (
            <button
              type="button"
              className={cx(warningActionButton, abiUnlockButtonStyles)}
              onClick={onFocusPanel}
            >
              {focusLabel ?? t('contract.unlock.openCustomAbi')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function NotAContractState({ chainId, address }: { chainId: number; address: string }) {
  useLocale();
  return (
    <div className={cardStyles}>
      <h2>{t('contract.notAContract.title')}</h2>
      <InfoGrid className={infoGridStyles}>
        <InfoItem label={t('contract.notAContract.address')}>{address}</InfoItem>
        <InfoItem label={t('contract.notAContract.addressType')}>
          {t('contract.notAContract.notContract')}
        </InfoItem>
        <InfoItem label={t('contract.notAContract.nextStep')}>
          <TypedLink
            className={notAContractLinkStyles}
            to={`/chain/${chainId}/address/${address}`}
          >
            {t('contract.notAContract.viewAsAddress')}
          </TypedLink>
        </InfoItem>
      </InfoGrid>
      <p>{noOnChainCodeCaveat()}</p>
    </div>
  );
}
