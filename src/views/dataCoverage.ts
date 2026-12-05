// Data-surface coverage declarations — one entry per route in
// `src/views/index.tsx`.
//
// ADR-0002 requires every data surface to declare HOW its data is sourced
// (live | cached-immutable | discovered | sampled | partial | unavailable)
// and forbids presenting partial data as complete. This manifest makes the
// declaration a checked contract instead of prose: the structural test
// `tests/unit/dataCoverageManifest.test.ts` pairs it with the route table
// and fails when a route appears without a declaration, when a declaration
// goes stale, or when a non-live data page claims a page-level badge it
// does not render. Pages with `badge: true` render `<CoverageBadge>` with
// the summary below; `live` pages (and inline-caveat tools) keep their
// provenance in copy, where a chip would repeat the obvious.
import {
  aggregateCoverage,
  type CoverageLevel,
  type CoverageSummary,
} from '@/components/ui/CoverageBadge';

export type RouteCoverageDeclaration =
  | { readonly kind: 'static' }
  | {
    readonly kind: 'data';
    readonly level: CoverageLevel;
    /** One sentence: what this level IS for this surface. */
    readonly detail: string;
    /** True when the page renders a page-level <CoverageBadge>. */
    readonly badge: boolean;
  };

// Static = no data claim at all (pure copy, a redirect, or a form/tool whose
// reads are live and unpersisted and whose copy already names the source).
export const ROUTE_COVERAGE: Readonly<Record<string, RouteCoverageDeclaration>> = {
  '/': { kind: 'static' },

  '/chain/:chainId': {
    kind: 'data',
    level: 'live',
    detail: 'Latest blocks, transactions and the gas tracker are read live from the chain RPC.',
    badge: false,
  },
  '/chain/:chainId/blocks': {
    kind: 'data',
    level: 'live',
    detail:
      'Block rows are read live from the chain RPC; finality labels come from the node’s safe/finalized heads when it serves them.',
    badge: false,
  },
  '/chain/:chainId/transactions': {
    kind: 'data',
    level: 'live',
    detail:
      'The list is read live from the chain RPC; method names resolve through the local signature cache.',
    badge: false,
  },
  '/chain/:chainId/pending': {
    kind: 'data',
    level: 'sampled',
    detail:
      'The pool is one node’s snapshot: other nodes may hold different entries, and listing does not imply inclusion.',
    badge: true,
  },
  '/chain/:chainId/broadcast': {
    kind: 'data',
    level: 'live',
    detail:
      'The pre-flight decode and the broadcast itself run live through the chain RPC; nothing is persisted.',
    badge: false,
  },
  '/chain/:chainId/contracts': {
    kind: 'data',
    level: 'cached-immutable',
    detail:
      'Lists the contract sources this explorer has cached — not an enumeration of the chain’s verified set.',
    badge: true,
  },
  '/chain/:chainId/tokens': {
    kind: 'data',
    // The directory itself is discovered; the page also renders DefiLlama
    // spot prices, which are sampled by definition — the page-level badge
    // takes the worst source, so sampled is the honest declaration.
    level: 'sampled',
    detail:
      'A curated list plus tokens opened in this browser; not a complete on-chain registry, and prices are sampled.',
    badge: true,
  },
  '/chain/:chainId/token/:address': {
    kind: 'data',
    level: 'discovered',
    detail:
      'Overview probes are live; transfers, holders and mint/burn come from a bounded transfer scan and may be incomplete.',
    badge: true,
  },
  '/chain/:chainId/charts': {
    kind: 'data',
    level: 'sampled',
    detail:
      'Daily charts are sampled client-side from block headers and feeHistory — not full-chain aggregation.',
    badge: true,
  },
  '/chain/:chainId/block/:blockNumber': {
    kind: 'data',
    level: 'live',
    detail:
      'The block and its logs are read live from the chain RPC; rows the backend has cached are immutable once finalized.',
    badge: false,
  },
  '/chain/:chainId/tx/:txHash': {
    kind: 'data',
    level: 'live',
    detail:
      'Transaction, receipt and trace are read live from the chain RPC; trace support depends on the node.',
    badge: false,
  },
  '/chain/:chainId/address/:address': {
    kind: 'data',
    level: 'discovered',
    detail:
      'Transactions are discovered by a balance-change search; token transfers, approvals and internal txns are window-bounded.',
    badge: true,
  },
  '/chain/:chainId/contract/:address': {
    kind: 'data',
    // Rendered badge = aggregateCoverage(source, events, storage); the
    // events channel is always 'discovered' (range-limited local index),
    // so the page never reads better than discovered even on the Source tab.
    level: 'discovered',
    detail:
      'Verified source is cached immutably when found; interactive reads, simulations and traces run live.',
    badge: true,
  },
  '/chain/:chainId/contract/:address/events': {
    kind: 'data',
    level: 'discovered',
    detail:
      'Decoded events come only from the block ranges you indexed — coverage is your configured ranges, not the contract’s lifetime.',
    badge: true,
  },

  '/search': {
    kind: 'data',
    level: 'live',
    detail:
      'Resolved live against the selected chain; local-index hits are marked, and an upstream failure renders as degraded with retry.',
    badge: false,
  },
  '/sql': {
    kind: 'data',
    level: 'live',
    detail:
      'A raw read-only query over this explorer’s DuckDB — the answer is the current database state, not a sample.',
    badge: false,
  },
  '/ops': {
    kind: 'data',
    level: 'live',
    detail:
      'Storage sizes and job counts are read from this process and its DuckDB at request time.',
    badge: false,
  },
  '/signatures': {
    kind: 'data',
    level: 'cached-immutable',
    detail:
      'Selector lookups are served from the local cache and openchain; misses are negative-cached for a bounded TTL.',
    badge: true,
  },

  '/tools': { kind: 'static' },
  '/help': { kind: 'static' },
  '/help/:topic': { kind: 'static' },
  '/about/coverage': { kind: 'static' },
};

/**
 * Badge props for a data route. Throws on a static/undeclared path: callers
 * are data pages, so a static path here is a wiring bug the manifest test
 * also catches. Pages hoist the call to module scope — the declaration is
 * static, so the summary is computed once per chunk.
 */
export function dataCoverageProps(routePath: string): CoverageSummary {
  const declaration = ROUTE_COVERAGE[routePath];
  if (declaration === undefined) {
    throw new Error(`dataCoverageProps: no coverage declaration for "${routePath}"`);
  }
  if (declaration.kind !== 'data') {
    throw new Error(`dataCoverageProps: "${routePath}" is declared static (no data surface)`);
  }
  return aggregateCoverage([{ level: declaration.level, detail: declaration.detail }]);
}
