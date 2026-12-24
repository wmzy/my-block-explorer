import React, { useState, useEffect, useMemo } from 'react';
import { cx } from '@linaria/core';
import { Input } from 'haze-ui';
import { useControl } from 'react-use-control';
import { AddCustomChainForm } from '../AddCustomChainForm';
import {
  getChainInfo,
  getSortedChains,
  searchChains,
  isPopularChain,
  getChainType,
} from '@/config/chains';
import { useClickOutside } from '@/util/useClickOutside';
import { t, useLocale } from '@/i18n';
import {
  selectorWrapper,
  selectorButton,
  selectorContent,
  selectorName,
  selectorMeta,
  selectorArrow,
  selectorArrowOpen,
  dropdown,
  dropdownSearch,
  dropdownHint,
  dropdownList,
  dropdownEmpty,
  chainItem,
  chainItemActive,
  chainItemHighlight,
  chainItemRow,
  chainItemName,
  testnetBadge,
  chainItemMeta,
  dropdownFooter,
  addChainButton,
} from './styles/chainSelector';

export function ChainSelector({
  currentChainId,
  onChainChange,
}: {
  currentChainId: number;
  onChainChange: (chainId: number) => void;
}) {
  useLocale();
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm, searchTermControl] = useControl('');
  const [highlightedIndex, setHighlightedIndex] = useState<number | null>(null);
  const [showAddChain, setShowAddChain] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setSearchTerm('');
      setHighlightedIndex(null);
      setShowAddChain(false);
    }
  }, [isOpen, setSearchTerm]);

  const filteredChains = useMemo(() => {
    return searchTerm ? searchChains(searchTerm) : getSortedChains();
  }, [searchTerm]);

  const currentChain = getChainInfo(currentChainId);

  const selectorRef = React.useRef<HTMLDivElement>(null);

  useClickOutside(selectorRef, () => setIsOpen(false), { enabled: isOpen });

  const selectChain = (chainId: number) => {
    onChainChange(chainId);
    setIsOpen(false);
    setSearchTerm('');
    setHighlightedIndex(null);
  };

  const handleFilterKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const count = filteredChains.length;
      if (count > 0) {
        setHighlightedIndex(prev =>
          prev === null ? (step === 1 ? 0 : count - 1) : (prev + step + count) % count,
        );
      }
    } else if (e.key === 'Enter') {
      const highlighted = highlightedIndex !== null ? filteredChains[highlightedIndex] : undefined;
      if (highlighted) selectChain(highlighted.id);
    }
  };

  const highlightedChain = highlightedIndex !== null ? filteredChains[highlightedIndex] : undefined;

  return (
    <div ref={selectorRef} className={selectorWrapper}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={selectorButton}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <div className={selectorContent}>
          <div className={selectorName}>
            {currentChain?.name ?? t('shell.chainSelector.unnamedChain', { id: currentChainId })}
            {getChainType(currentChainId) === 'testnet' && (
              <span className={testnetBadge}>{t('shell.chainSelector.testnetBadge')}</span>
            )}
          </div>
          <div className={selectorMeta}>
            {t('shell.chainSelector.meta', {
              id: currentChainId,
              symbol: currentChain?.nativeCurrency.symbol ?? '',
            })}
            {isPopularChain(currentChainId) && ' ⭐'}
          </div>
        </div>
        <span className={cx(selectorArrow, isOpen ? selectorArrowOpen : undefined)}>▼</span>
      </button>

      {isOpen && (
        <div className={dropdown}>
          <div className={dropdownSearch}>
            <Input
              placeholder={t('shell.chainSelector.searchPlaceholder')}
              value={searchTermControl}
              onChange={() => {
                setHighlightedIndex(null);
              }}
              onKeyDown={handleFilterKeyDown}
              aria-controls="chain-selector-listbox"
              aria-activedescendant={
                highlightedChain ? `chain-option-${highlightedChain.id}` : undefined
              }
              autoFocus
            />
            {searchTerm && (
              <div className={dropdownHint}>
                <span>{t('shell.chainSelector.foundHint', { count: filteredChains.length })}</span>
                {filteredChains.length > 0 && <span>{t('shell.chainSelector.keyboardHint')}</span>}
              </div>
            )}
          </div>

          <div
            className={dropdownList}
            role="listbox"
            id="chain-selector-listbox"
            aria-label={t('shell.chainSelector.listboxLabel')}
            style={showAddChain ? { display: 'none' } : undefined}
          >
            {filteredChains.length === 0 ? (
              <div className={dropdownEmpty}>{t('shell.chainSelector.empty')}</div>
            ) : (
              filteredChains.map((chain, index) => {
                const chainType = getChainType(chain.id);
                const isActive = currentChainId === chain.id;

                return (
                  <button
                    key={chain.id}
                    role="option"
                    aria-selected={isActive}
                    id={`chain-option-${chain.id}`}
                    aria-current={isActive ? 'true' : undefined}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => selectChain(chain.id)}
                    className={cx(
                      chainItem,
                      isActive ? chainItemActive : undefined,
                      highlightedIndex === index ? chainItemHighlight : undefined,
                    )}
                  >
                    <div className={chainItemRow}>
                      <div>
                        <div className={chainItemName}>
                          {chain.name}
                          {isPopularChain(chain.id) && <span>⭐</span>}
                          {chainType === 'testnet' && (
                            <span className={testnetBadge}>
                              {t('shell.chainSelector.testnetBadge')}
                            </span>
                          )}
                        </div>
                        <div className={chainItemMeta}>
                          {t('shell.chainSelector.meta', {
                            id: chain.id,
                            symbol: chain.nativeCurrency.symbol,
                          })}
                        </div>
                      </div>
                      {isActive && (
                        <span aria-hidden="true" style={{ color: 'var(--haze-color-primary)' }}>
                          ✓
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className={dropdownFooter}>
            {showAddChain ? (
              <>
                <AddCustomChainForm
                  onAdded={chain => {
                    selectChain(chain.chainId);
                  }}
                />
                <button
                  type="button"
                  className={addChainButton}
                  onClick={() => setShowAddChain(false)}
                >
                  {t('shell.chainSelector.backToList')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className={addChainButton}
                onClick={() => setShowAddChain(true)}
              >
                {t('shell.chainSelector.addViaRpc')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
