import type { Dispatch, SetStateAction } from 'react';
import { css, cx } from '@linaria/core';
import { noticeBoxWarn, warningActionButton } from './styles';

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

const diamondNoticeStyles = css`
  margin-bottom: 20px;
  font-size: 14px;
`;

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

      {isDiamond && (
        <div role="status" className={cx(noticeBoxWarn, diamondNoticeStyles)}>
          Diamond proxy — {diamondFacets.length} facets. Source, ABI, Events and Storage below
          show facet[0] only; Interact merges every facet&apos;s ABI.
        </div>
      )}
    </>
  );
}
