import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { NO_ON_CHAIN_CODE_CAVEAT } from '@/components/ui/wrongRouteCopy';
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
              {switchLabel ?? 'Switch to Proxy view'}
            </button>
          )}
          {onFocusPanel && (
            <button
              type="button"
              className={cx(warningActionButton, abiUnlockButtonStyles)}
              onClick={onFocusPanel}
            >
              {focusLabel ?? 'Open custom ABI panel'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function NotAContractState({ chainId, address }: { chainId: number; address: string }) {
  return (
    <div className={cardStyles}>
      <h2>This address is not a contract on this chain</h2>
      <InfoGrid className={infoGridStyles}>
        <InfoItem label="Address">{address}</InfoItem>
        <InfoItem label="Address type">Not a contract</InfoItem>
        <InfoItem label="Next step">
          <TypedLink
            className={notAContractLinkStyles}
            to={`/chain/${chainId}/address/${address}`}
          >
            View as address →
          </TypedLink>
        </InfoItem>
      </InfoGrid>
      <p>{NO_ON_CHAIN_CODE_CAVEAT}</p>
    </div>
  );
}
