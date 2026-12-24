// Coverage honesty vocabulary (docs/i18n-design-zh.md §8.1) and the per-route
// `dataCoverage` detail sentences. The English strings are the pre-i18n copy verbatim.

export const coverage = {
  'coverage.label': 'Data coverage: {level}',
  'coverage.word.live': 'live',
  'coverage.word.cachedImmutable': 'cached',
  'coverage.word.discovered': 'discovered',
  'coverage.word.sampled': 'sampled',
  'coverage.word.partial': 'partial',
  'coverage.word.unavailable': 'unavailable',
  'coverage.toggle.show': 'Show data coverage details',
  'coverage.toggle.hide': 'Hide data coverage details',
  'coverage.toggle.title': 'What this coverage means, per data source',
  'coverage.legendLink': 'What do these levels mean?',

  'coverage.route.home':
    'Latest blocks, transactions and the gas tracker are read live from the chain RPC.',
  'coverage.route.blocks':
    'Block rows are read live from the chain RPC; finality labels come from the node’s safe/finalized heads when it serves them.',
  'coverage.route.transactions':
    'The list is read live from the chain RPC; method names resolve through the local signature cache.',
  'coverage.route.pending':
    'The pool is one node’s snapshot: other nodes may hold different entries, and listing does not imply inclusion.',
  'coverage.route.broadcast':
    'The pre-flight decode and the broadcast itself run live through the chain RPC; nothing is persisted.',
  'coverage.route.dev':
    'Dev-node controls (accounts, mining, time, snapshots, reset) run live through the chain RPC; snapshot and impersonation lists are recorded in this browser only.',
  'coverage.route.contracts':
    'Lists the contract sources this explorer has cached — not an enumeration of the chain’s verified set.',
  'coverage.route.tokens':
    'A curated list plus tokens opened in this browser; not a complete on-chain registry, and prices are sampled.',
  'coverage.route.token':
    'Overview probes are live; transfers, holders and mint/burn come from a bounded transfer scan and may be incomplete.',
  'coverage.route.charts':
    'Daily charts are sampled client-side from block headers and feeHistory — not full-chain aggregation.',
  'coverage.route.block':
    'The block and its logs are read live from the chain RPC; rows the backend has cached are immutable once finalized.',
  'coverage.route.transaction':
    'Transaction, receipt and trace are read live from the chain RPC; trace support depends on the node.',
  'coverage.route.address':
    'Transactions are discovered by a balance-change search; token transfers, approvals and internal txns are window-bounded.',
  'coverage.route.contract':
    'Verified source is cached immutably when found; interactive reads, simulations and traces run live.',
  'coverage.route.contractEvents':
    'Decoded events come only from the block ranges you indexed — coverage is your configured ranges, not the contract’s lifetime.',
  'coverage.route.search':
    'Resolved live against the selected chain; local-index hits are marked, and an upstream failure renders as degraded with retry.',
  'coverage.route.sql':
    'A raw read-only query over this explorer’s DuckDB — the answer is the current database state, not a sample.',
  'coverage.route.ops':
    'Storage sizes and job counts are read from this process and its DuckDB at request time.',
  'coverage.route.signatures':
    'Selector lookups are served from the local cache and openchain; misses are negative-cached for a bounded TTL.',
} as const;

export type CoverageMessages = typeof coverage;
