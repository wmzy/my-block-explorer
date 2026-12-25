import type { Dispatch, SetStateAction } from 'react';
import { css, cx } from '@linaria/core';
import { t, useLocale } from '@/i18n';
import { badgeWarn } from './styles';
import type { ContractABI } from './types';
import type { TabId } from './useContractRouteState';

const proxyToggleStyles = css`
  display: flex;
  align-items: center;

  .toggle-label {
    font-size: 13px;
    color: var(--haze-color-text-muted);
    margin-right: 8px;
  }

  .toggle-group {
    display: flex;
    background: var(--haze-color-bg-muted);
    border-radius: 16px;
    padding: 2px;
  }

  .toggle-option {
    padding: 4px 12px;
    font-size: 13px;
    border: none;
    background: none;
    cursor: pointer;
    border-radius: 14px;
    color: var(--haze-color-text-muted);
    transition: all 0.2s;

    &:hover {
      color: var(--haze-color-text);
    }

    &.active {
      background: var(--haze-color-bg);
      color: var(--haze-color-primary);
      box-shadow: var(--haze-shadow-sm);
    }
  }
`;

const customAbiBadgeStyles = css`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 12px;
  align-self: center;
  padding: 2px 10px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
`;

const customAbiBadgeClearStyles = css`
  border: none;
  background: none;
  padding: 0;
  color: var(--haze-color-warning);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;

  &:hover {
    color: var(--haze-color-warning-hover);
  }
`;

type ContractTabBarProps = {
  className: string;
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  isProxy: boolean | undefined;
  contractTarget: 'proxy' | 'impl';
  setContractTarget: Dispatch<SetStateAction<'proxy' | 'impl'>>;
  effectiveABI: ContractABI | null;
  abiHasEvents: boolean;
  customAbiActive: boolean;
  customAbiShadowed: boolean;
  handleClearCustomAbi: () => void;
};

export function ContractTabBar({
  className,
  activeTab,
  setActiveTab,
  isProxy,
  contractTarget,
  setContractTarget,
  effectiveABI,
  abiHasEvents,
  customAbiActive,
  customAbiShadowed,
  handleClearCustomAbi,
}: ContractTabBarProps) {
  useLocale();
  return (
    <div className={className}>
      <div className="tabs-left">
        <button
          className={`tab ${activeTab === 'source' ? 'active' : ''}`}
          onClick={() => setActiveTab('source')}
        >
          {t('contract.tab.source')}
        </button>
        <button
          className={`tab ${activeTab === 'abi' ? 'active' : ''}`}
          onClick={() => setActiveTab('abi')}
        >
          ABI
        </button>
        <button
          className={`tab ${activeTab === 'events' ? 'active' : ''}`}
          onClick={() => setActiveTab('events')}
        >
          {abiHasEvents && effectiveABI
            ? t('contract.tab.eventsWithCount', { count: effectiveABI.events.length })
            : t('contract.tab.events')}
        </button>
        <button
          className={`tab ${activeTab === 'storage' ? 'active' : ''}`}
          onClick={() => setActiveTab('storage')}
        >
          {t('contract.tab.storage')}
        </button>
        <button
          className={`tab ${activeTab === 'interact' ? 'active' : ''}`}
          onClick={() => setActiveTab('interact')}
        >
          {t('contract.tab.interact')}
        </button>
        {(customAbiActive || customAbiShadowed) && (
          <span
            className={cx(badgeWarn, customAbiBadgeStyles)}
            title={
              customAbiActive
                ? t('contract.tab.customAbiActiveTitle')
                : t('contract.tab.customAbiShadowedTitle')
            }
          >
            <span>{t('contract.tab.customAbi')}</span>
            <button
              type="button"
              className={customAbiBadgeClearStyles}
              aria-label={t('contract.tab.clearCustomAbi')}
              onClick={handleClearCustomAbi}
            >
              ×
            </button>
          </span>
        )}
      </div>
      {isProxy && (
        <div className={proxyToggleStyles}>
          <span className="toggle-label">{t('contract.tab.view')}</span>
          <div className="toggle-group">
            <button
              className={`toggle-option ${contractTarget === 'proxy' ? 'active' : ''}`}
              onClick={() => setContractTarget('proxy')}
            >
              {t('contract.tab.viewProxy')}
            </button>
            <button
              className={`toggle-option ${contractTarget === 'impl' ? 'active' : ''}`}
              onClick={() => setContractTarget('impl')}
            >
              {t('contract.tab.viewImplementation')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
