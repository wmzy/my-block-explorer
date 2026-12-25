import type { Dispatch, SetStateAction } from 'react';
import { css, cx } from '@linaria/core';
import { t, useLocale } from '@/i18n';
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
  useLocale();
  return (
    <>
      {customAbiShadowed && !shadowNoticeDismissed && (
        <div role="status" className={cx(noticeBoxWarn, shadowNoticeStyles)}>
          <span>{t('contract.notice.shadowed')}</span>
          <div className={shadowNoticeActionsStyles}>
            <button
              type="button"
              className={cx(warningActionButton, shadowNoticeButtonStyles)}
              onClick={handleClearCustomAbi}
            >
              {t('contract.notice.clearCustomAbi')}
            </button>
            <button
              type="button"
              className={cx(shadowNoticeSecondaryStyles, shadowNoticeButtonStyles)}
              onClick={() => setShadowNoticeDismissed(true)}
            >
              {t('contract.notice.keep')}
            </button>
          </div>
        </div>
      )}

      {isDiamond && (
        <div role="status" className={cx(noticeBoxWarn, diamondNoticeStyles)}>
          {t('contract.notice.diamond', { count: diamondFacets.length })}
        </div>
      )}
    </>
  );
}
