import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { css, cx } from '@linaria/core';
import { navigate } from '@native-router/core';
import { useRouter } from '@native-router/react';
import { getChainName } from '@/config/chains';
import { getPreferredChainId, readRememberedChainId } from '@/views/Home/Landing';
import {
  nextThemePreference,
  readThemePreference,
  setDocumentThemeAttribute,
  storeThemePreference,
} from '@/themePreference';

type PaletteOpener = () => void;

const openers = new Set<PaletteOpener>();

function registerCommandPaletteOpener(opener: PaletteOpener): void {
  openers.add(opener);
}

function unregisterCommandPaletteOpener(opener: PaletteOpener): void {
  openers.delete(opener);
}

export function openCommandPalette(): void {
  openers.forEach(opener => opener());
}

type PaletteAction = {
  id: string;
  title: string;
  hint: string;
  to?: string;
  admin?: boolean;
  run?: () => void;
  keywords?: string[];
};

export function buildPaletteActions(chainId: number, chainName: string): PaletteAction[] {
  const on = `${chainName}`;
  return [
    {
      id: 'blocks',
      title: 'Blocks',
      hint: `Latest blocks on ${on}`,
      to: `/chain/${chainId}/blocks`,
      keywords: ['block list', 'height', 'finality'],
    },
    {
      id: 'transactions',
      title: 'Transactions',
      hint: `Recent transactions on ${on}`,
      to: `/chain/${chainId}/transactions`,
      keywords: ['tx list', 'txs', 'transfers'],
    },
    {
      id: 'pending',
      title: 'Pending',
      hint: `The node's pending pool on ${on} (live RPC)`,
      to: `/chain/${chainId}/pending`,
      keywords: ['mempool', 'txpool', 'pool', 'queued'],
    },
    {
      id: 'broadcast',
      title: 'Broadcast',
      hint: `Publish a signed raw transaction on ${on}`,
      to: `/chain/${chainId}/broadcast`,
      keywords: ['send', 'raw tx', 'publish', 'submit'],
    },
    {
      id: 'contracts',
      title: 'Contracts',
      hint: `Cached verified-contract directory on ${on}`,
      to: `/chain/${chainId}/contracts`,
      keywords: ['directory', 'verified', 'sources'],
    },
    {
      id: 'tokens',
      title: 'Tokens',
      hint: `Token directory on ${on}`,
      to: `/chain/${chainId}/tokens`,
      keywords: ['token list', 'erc20', 'erc721', 'nft'],
    },
    {
      id: 'charts',
      title: 'Charts',
      hint: `Daily charts sampled from RPC on ${on}`,
      to: `/chain/${chainId}/charts`,
      keywords: ['stats', 'history', 'fees'],
    },
    {
      id: 'search',
      title: 'Search',
      hint: 'Cross-chain search through the backend index',
      to: '/search',
      keywords: ['find', 'lookup', 'global'],
    },
    {
      id: 'signatures',
      title: 'Signatures',
      hint: 'Resolve function selectors and event topic0 hashes',
      to: '/signatures',
      keywords: ['selector', 'topic0', '4byte', 'abi'],
    },
    {
      id: 'tools',
      title: 'Tools',
      hint: 'Every tool on one page (the touch-friendly hub)',
      to: '/tools',
      keywords: ['hub', 'all tools', 'palette'],
    },
    {
      id: 'help',
      title: 'Help',
      hint: 'How this explorer works: topics, shortcuts, glossary, FAQ',
      to: '/help',
      keywords: ['docs', 'guide', 'faq', 'questions', 'how to'],
    },
    {
      id: 'coverage',
      title: 'Coverage legend',
      hint: 'What the live / cached / sampled chips mean',
      to: '/about/coverage',
      keywords: ['about', 'vocabulary', 'badge'],
    },
    {
      id: 'sql',
      title: 'SQL console',
      hint: 'Read-only admin-gated queries against the explorer\'s DuckDB',
      to: '/sql',
      admin: true,
      keywords: ['query', 'database', 'duckdb'],
    },
    {
      id: 'ops',
      title: 'Ops',
      hint: 'Operator dashboard: storage, indexing, watch, rate limits',
      to: '/ops',
      admin: true,
      keywords: ['operator', 'dashboard', 'storage', 'backup'],
    },
    {
      id: 'theme',
      title: 'Toggle theme',
      hint: 'Cycle Light → Dark → System',
      run: cycleThemePreference,
      keywords: ['dark', 'light', 'appearance', 'mode'],
    },
  ];
}

export function filterActions(actions: PaletteAction[], query: string): PaletteAction[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return actions;
  return actions.filter(action => {
    if (action.title.toLowerCase().includes(needle)) return true;
    return action.keywords?.some(keyword => keyword.toLowerCase().includes(needle)) ?? false;
  });
}

export function nextActiveIndex(activeIndex: number, optionCount: number, delta: 1 | -1): number {
  if (optionCount <= 0) return 0;
  return (activeIndex + delta + optionCount) % optionCount;
}

export function cycleThemePreference(): void {
  const next = nextThemePreference(readThemePreference());
  setDocumentThemeAttribute(next);
  storeThemePreference(next);
}

const overlay = css`
  position: fixed;
  inset: 0;
  z-index: 200;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding: 12vh var(--haze-space-4) var(--haze-space-4);

  @media (max-width: 767px) {
    display: none;
  }
`;

const dialogStyle = css`
  width: min(560px, 100%);
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  box-shadow: var(--haze-shadow-lg);
  overflow: hidden;
`;

const inputStyle = css`
  border: none;
  border-bottom: 1px solid var(--haze-color-border);
  background: transparent;
  padding: var(--haze-space-4) var(--haze-space-5);
  font-family: var(--haze-font-sans);
  font-size: var(--haze-text-base);
  color: var(--haze-color-text);
  outline: none;

  &::placeholder {
    color: var(--haze-color-text-muted);
  }
`;

const listStyle = css`
  list-style: none;
  margin: 0;
  padding: var(--haze-space-2);
  overflow-y: auto;
  flex: 1;
`;

const optionStyle = css`
  display: flex;
  align-items: baseline;
  gap: var(--haze-space-2);
  padding: var(--haze-space-2) var(--haze-space-3);
  border-radius: var(--haze-radius-md);
  cursor: pointer;
`;

const optionActiveStyle = css`
  background: var(--haze-color-bg-muted);
`;

const optionTitleStyle = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  white-space: nowrap;
`;

const adminChipStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-full);
  padding: 0 var(--haze-space-2);
  white-space: nowrap;
`;

const optionHintStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  text-align: right;
`;

const emptyStyle = css`
  padding: var(--haze-space-4) var(--haze-space-3);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
`;

const footnoteStyle = css`
  border-top: 1px solid var(--haze-color-border);
  padding: var(--haze-space-2) var(--haze-space-5);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

type CommandPaletteProps = {
  currentChainId?: number;
};

const NO_ACTIONS: PaletteAction[] = [];

export default function CommandPalette({ currentChainId }: CommandPaletteProps = {}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const actions = useMemo(() => {
    if (!open) return NO_ACTIONS;
    const effectiveChainId = currentChainId ?? readRememberedChainId() ?? getPreferredChainId();
    return buildPaletteActions(effectiveChainId, getChainName(effectiveChainId));
  }, [currentChainId, open]);

  const filtered = useMemo(() => filterActions(actions, query), [actions, query]);

  const effectiveActive = Math.min(activeIndex, Math.max(filtered.length - 1, 0));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const opener = () => setOpen(true);
    registerCommandPaletteOpener(opener);
    return () => unregisterCommandPaletteOpener(opener);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    inputRef.current?.focus();
  }, [open]);

  const close = () => setOpen(false);

  const selectAction = (action: PaletteAction) => {
    close();
    if (action.to !== undefined) {
      navigate(router, action.to).catch(() => undefined);
    } else {
      action.run?.();
    }
  };

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(nextActiveIndex(effectiveActive, filtered.length, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(nextActiveIndex(effectiveActive, filtered.length, -1));
    } else if (event.key === 'Enter') {
      const action = filtered[effectiveActive];
      if (action !== undefined) {
        event.preventDefault();
        selectAction(action);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      event.preventDefault();
    }
  };

  const onOverlayMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) close();
  };

  if (!open) return null;

  const activeOptionId =
    filtered.length > 0 ? `command-palette-option-${effectiveActive}` : undefined;

  return (
    <div className={overlay} onMouseDown={onOverlayMouseDown}>
      <div className={dialogStyle} role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={inputRef}
          className={inputStyle}
          type="text"
          value={query}
          placeholder="Jump to a page or tool…"
          aria-label="Search actions"
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-listbox"
          aria-activedescendant={activeOptionId}
          onChange={event => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onInputKeyDown}
        />
        <ul id="command-palette-listbox" role="listbox" aria-label="Actions" className={listStyle}>
          {filtered.map((action, index) => (
            <li
              key={action.id}
              id={`command-palette-option-${index}`}
              role="option"
              aria-selected={index === effectiveActive}
              className={cx(optionStyle, index === effectiveActive && optionActiveStyle)}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => selectAction(action)}
            >
              <span className={optionTitleStyle}>{action.title}</span>
              {action.admin === true && (
                <span
                  className={adminChipStyle}
                  title="Admin-gated — requires the server's admin token where configured"
                >
                  admin
                </span>
              )}
              <span className={optionHintStyle}>{action.hint}</span>
            </li>
          ))}
          {filtered.length === 0 && (
            <li className={emptyStyle} role="option" aria-selected="false" aria-disabled="true">
              No matching action — the Tools page lists every tool.
            </li>
          )}
        </ul>
        <div className={footnoteStyle}>↑ ↓ move · Enter open · Esc close</div>
      </div>
    </div>
  );
}
