import type { Dispatch, SetStateAction } from 'react';
import { css, cx } from '@linaria/core';
import { noticeBoxWarn, warningActionButton } from './styles';

// One-time notice for a stored custom ABI silently shadowed by a server
// ABI that appeared after the paste (the contract got verified): the paste
// stays in localStorage but is no longer used. Amber palette matches the
// other custom-ABI affordances on this page (colors from noticeBoxWarn).
const shadowNoticeStyles = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 20px;
  font-size: 14px;
`;

const shadowNoticeActionsStyles = css`
  display: flex;
  gap: 8px;
`;

// Amber notice for EIP-2535 diamond proxies: source/ABI/events/storage
// render facet[0] only, so the diamond must not read as a plain proxy with
// a single implementation. Same palette as the custom-ABI notices
// (colors from noticeBoxWarn).
const diamondNoticeStyles = css`
  margin-bottom: 20px;
  font-size: 14px;
`;

// Layout shared by the shadow-notice action buttons; colors come from the
// warningActionButton family (primary) and the local amber secondary below.
const shadowNoticeButtonStyles = css`
  padding: 6px 14px;
  font-size: 13px;
  border-radius: 4px;
`;

const shadowNoticeSecondaryStyles = css`
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--haze-color-border);
  color: var(--haze-color-warning);

  &:hover {
    background: var(--haze-color-warning-subtle);
  }
`;

type ContractNoticesProps = {
  customAbiShadowed: boolean;
  shadowNoticeDismissed: boolean;
  setShadowNoticeDismissed: Dispatch<SetStateAction<boolean>>;
  handleClearCustomAbi: () => void;
  isDiamond: boolean;
  diamondFacets: string[];
};

export function ContractNotices({
  customAbiShadowed,
  shadowNoticeDismissed,
  setShadowNoticeDismissed,
  handleClearCustomAbi,
  isDiamond,
  diamondFacets,
}: ContractNoticesProps) {
  return (
    <>
      {/* A server ABI that appeared after the paste silently shadows
          it; the one-time notice names the state and offers the
          explicit choice (Clear frees the stale localStorage entry,
          Keep only hides the banner for this session). */}
      {customAbiShadowed && !shadowNoticeDismissed && (
        <div role="status" className={cx(noticeBoxWarn, shadowNoticeStyles)}>
          <span>
            This contract is now verified server-side — your pasted custom ABI is no longer
            used.
          </span>
          <div className={shadowNoticeActionsStyles}>
            <button
              type="button"
              className={cx(warningActionButton, shadowNoticeButtonStyles)}
              onClick={handleClearCustomAbi}
            >
              Clear custom ABI
            </button>
            <button
              type="button"
              className={cx(shadowNoticeSecondaryStyles, shadowNoticeButtonStyles)}
              onClick={() => setShadowNoticeDismissed(true)}
            >
              Keep
            </button>
          </div>
        </div>
      )}

      {/* EIP-2535 diamonds: the source/ABI/events/storage panels below
          render facet[0] only — name the limitation instead of
          presenting the diamond as a single-implementation proxy.
          Interact is the exception: it merges every facet's ABI. */}
      {isDiamond && (
        <div role="status" className={cx(noticeBoxWarn, diamondNoticeStyles)}>
          Diamond proxy — {diamondFacets.length} facets. Source, ABI, Events and Storage below
          show facet[0] only; Interact merges every facet&apos;s ABI.
        </div>
      )}
    </>
  );
}
