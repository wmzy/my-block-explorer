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
  const [isOpen, setIsOpen] = useState(false);
  // A Control (not a plain value): the close effect below resets the search
  // term, and haze-ui's Input only follows that reset through a Control —
  // a plain value prop is its initial value. See AddressQr.tsx.
  const [searchTerm, setSearchTerm, searchTermControl] = useControl('');
  // Index into filteredChains of the keyboard-highlighted option.
  // null = nothing highlighted: Enter must do nothing until the user
  // has actually moved the highlight (or clicked) — a bare Enter used
  // to blind-pick the first filter hit, switching chains unasked.
  const [highlightedIndex, setHighlightedIndex] = useState<number | null>(null);
  // Whether the dropdown footer shows the shared AddCustomChainForm
  // (register an EVM chain viem does not ship by pointing the explorer
  // at its RPC).
  const [showAddChain, setShowAddChain] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setSearchTerm('');
      setHighlightedIndex(null);
      setShowAddChain(false);
    }
    // setSearchTerm is useControl's setter — the identity-stable useState
    // dispatcher underneath, which the hooks rule cannot recognize through
    // the wrapper and therefore asks for.
  }, [isOpen, setSearchTerm]);

  const filteredChains = useMemo(() => {
    return searchTerm ? searchChains(searchTerm) : getSortedChains();
  }, [searchTerm]);

  const currentChain = getChainInfo(currentChainId);

  const selectorRef = React.useRef<HTMLDivElement>(null);

  // Same dismissal contract the hand-rolled effect had: a press outside
  // the wrapper closes; the wrapper ref replaces the data-attribute
  // closest() probe, and the listener rides the open state.
  useClickOutside(selectorRef, () => setIsOpen(false), { enabled: isOpen });

  const selectChain = (chainId: number) => {
    onChainChange(chainId);
    setIsOpen(false);
    setSearchTerm('');
    setHighlightedIndex(null);
  };

  // Arrow keys drive the option highlight (the caret must not move);
  // Enter confirms exactly the highlighted option and never falls back
  // to a first-hit pick when nothing is highlighted.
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
            {currentChain?.name ?? `Chain ${currentChainId}`}
            {getChainType(currentChainId) === 'testnet' && (
              <span className={testnetBadge}>Testnet</span>
            )}
          </div>
          <div className={selectorMeta}>
            ID: {currentChainId} • {currentChain?.nativeCurrency.symbol}
            {isPopularChain(currentChainId) && ' ⭐'}
          </div>
        </div>
        <span className={cx(selectorArrow, isOpen ? selectorArrowOpen : undefined)}>▼</span>
      </button>

      {isOpen && (
        <div className={dropdown}>
          <div className={dropdownSearch}>
            <Input
              placeholder="Search chain name, ID, or symbol..."
              value={searchTermControl}
              onChange={() => {
                // The filter rebuilds the list — a stale highlight index
                // would point at the wrong chain (or past the end).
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
                <span>
                  Found
                  {filteredChains.length} chains
                </span>
                {filteredChains.length > 0 && <span>↑↓ to highlight · Enter to select</span>}
              </div>
            )}
          </div>

          <div
            className={dropdownList}
            role="listbox"
            id="chain-selector-listbox"
            aria-label="Chains"
            style={showAddChain ? { display: 'none' } : undefined}
          >
            {filteredChains.length === 0 ? (
              <div className={dropdownEmpty}>No matching chains found</div>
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
                    // The current chain is a state of the list, not just a
                    // visual tick — screen readers announce it as current.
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
                          {chainType === 'testnet' && <span className={testnetBadge}>Testnet</span>}
                        </div>
                        <div className={chainItemMeta}>
                          ID: {chain.id} • {chain.nativeCurrency.symbol}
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
                    // The chain is registered locally by the service, so
                    // selecting it lands on a resolvable /chain/:id view.
                    selectChain(chain.chainId);
                  }}
                />
                <button
                  type="button"
                  className={addChainButton}
                  onClick={() => setShowAddChain(false)}
                >
                  ← Back to chain list
                </button>
              </>
            ) : (
              <button
                type="button"
                className={addChainButton}
                onClick={() => setShowAddChain(true)}
              >
                + Add chain via RPC
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
