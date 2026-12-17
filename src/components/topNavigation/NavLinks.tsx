import { useRouter } from '@native-router/react';
import { cx } from '@linaria/core';
import { goTo } from './goTo';
import { navLinks, navLink, navLinkMuted, navDivider } from './styles/bar';

// In-app page links, on the bar's own second row (see navLinks): the
// block/transaction/pending lists, broadcast, the contract and token
// directories, the daily charts derived from live RPC sampling, the tools
// hub and the admin pair. Placed after the primary row so DOM order
// matches the visual order for keyboard users.
export function NavLinks({ currentChainId }: { currentChainId: number }) {
  const router = useRouter();

  return (
    <div className={navLinks}>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/blocks`)}
      >
        Blocks
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/transactions`)}
      >
        Transactions
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/pending`)}
      >
        Pending
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/broadcast`)}
      >
        Broadcast
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/contracts`)}
      >
        Contracts
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/tokens`)}
      >
        Tokens
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/charts`)}
      >
        Charts
      </button>
      {/* Tools hub: every tool on one page (SQL console, Ops,
          Signatures, Coverage legend, Broadcast…) — also the
          command palette's touch fallback. Not chain-scoped, so it
          links the bare /tools path like the admin group below. */}
      <button type="button" className={navLink} onClick={() => goTo(router, '/tools')}>
        Tools
      </button>
      {/* Help section: the answer index (topics, shortcuts,
          glossary, FAQ). Not chain-scoped — the copy is the same on
          every chain — so it links the bare /help path. */}
      <button type="button" className={navLink} onClick={() => goTo(router, '/help')}>
        Help
      </button>
      {/* Admin group, visually separated from the page links: the
          SQL console runs admin-gated read-only queries against the
          explorer's own DuckDB. Not chain-scoped (it queries the
          main database), so it links to the bare /sql path. */}
      <span className={navDivider} data-testid="nav-admin-divider" aria-hidden="true" />
      <button
        type="button"
        className={cx(navLink, navLinkMuted)}
        aria-label="SQL console (admin)"
        onClick={() => goTo(router, '/sql')}
      >
        SQL
      </button>
      {/* Ops joins the admin group: an operator-facing read-only
          dashboard (storage, indexing, watch, rate limits) — same
          non-chain-scoped, secondary-tier treatment as SQL. */}
      <button
        type="button"
        className={cx(navLink, navLinkMuted)}
        aria-label="Ops overview (admin)"
        onClick={() => goTo(router, '/ops')}
      >
        Ops
      </button>
    </div>
  );
}
