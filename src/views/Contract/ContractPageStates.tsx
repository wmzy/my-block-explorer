import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { NO_ON_CHAIN_CODE_CAVEAT } from '@/components/ui/wrongRouteCopy';
import { cardStyles, noticeBoxWarn, warningActionButton, infoGridStyles } from './styles';

// Dedicated not-a-contract state (P1-2): the address-page link mirrors the
// Sourcify deep link's affordance in the info grid (blue, underline on
// hover).
const notAContractLinkStyles = css`
  color: var(--haze-color-primary);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

// Inline unlock pointer rendered by the ABI/Interact tabs when the contract
// has no server ABI and nothing pasted yet. Colors come from the shared
// noticeBoxWarn family (composed at the JSX site).
const abiUnlockStyles = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 14px;
`;

// Layout half of the unlock button; colors/hover/disabled come from the
// shared warningActionButton family.
const abiUnlockButtonStyles = css`
  padding: 6px 14px;
  font-size: 13px;
  border-radius: 4px;
`;

// Wraps the unlock hint's action buttons when both exist (paste-ABI jump +
// switch-to-Proxy): keeps them on one row on wide screens.
const abiUnlockActionsStyles = css`
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
`;

// Shown by the ABI/Interact/Events tab panels when the contract has no
// usable ABI (or none with event definitions): the panel below the tab bar
// is the only way to unlock the surface, so the pointer jumps focus
// straight to its textarea. onFocusPanel is omitted when no custom ABI
// panel is rendered (a server ABI without event definitions has nothing to
// focus). onSwitchView is offered only in the proxy tier of the locked
// state (unverified implementation): it flips the existing proxy/impl
// toggle to the Proxy view, whose own server ABI unlocks the surface
// without any pasting.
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

// Dedicated state for the not_a_contract 404 (C-1 contract): a plain EOA
// (or an address with no on-chain code) deep-linked onto the contract
// route. Reads like the info card — not a raw error strip — explains both
// possible causes in one sentence, and hands the user the address page
// where balances and transactions actually live.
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
