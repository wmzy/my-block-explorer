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

  'coverage.legend.title': 'Data Coverage',
  'coverage.legend.subtitle': 'What the coverage badges on this explorer mean',
  'coverage.legend.sixLevels': 'The six levels',
  'coverage.legend.intro':
    'Every data page carries a small badge summarizing how its numbers were obtained. The badge takes the worst level across that page’s data sources, so a page never looks better than its weakest source.',
  'coverage.legend.examplePrefix': 'Example: {example}',
  'coverage.legend.definition.live':
    'Read from the node at the moment the page was opened.',
  'coverage.legend.example.live':
    'The balance and nonce on an address page come from a live RPC call, so they match the chain head, not an index.',
  'coverage.legend.definition.cachedImmutable':
    'Stored in this explorer’s database because it cannot change after it is written.',
  'coverage.legend.example.cachedImmutable':
    'Verified contract source and ABI: once verified, the bytes are permanent, so the stored copy is authoritative.',
  'coverage.legend.definition.discovered':
    'Found by scanning, so the list is complete only within the range actually walked.',
  'coverage.legend.example.discovered':
    'Token holdings on an address page come from a windowed scan of transfer events; transfers outside the window are not counted.',
  'coverage.legend.definition.sampled':
    'Measured at intervals instead of at every point, so values between samples are approximations.',
  'coverage.legend.example.sampled':
    'The daily charts sample block headers over time; a day on a chart is computed from samples, not from every block.',
  'coverage.legend.definition.partial':
    'Some of the expected data is present and some is not, usually because a scan was capped or is still running.',
  'coverage.legend.example.partial':
    'Transaction history for an address is partial while the explorer is still walking blocks toward the chain head.',
  'coverage.legend.definition.unavailable':
    'The source could not be read at all — the endpoint does not expose it, or the request failed.',
  'coverage.legend.example.unavailable':
    'The pending-pool page reads unavailable when a public RPC keeps its txpool endpoint private.',
  'coverage.legend.whyTitle': 'Why numbers may differ from Etherscan/Blockscout',
  'coverage.legend.why1':
    'Full-indexer explorers such as Etherscan and Blockscout run an indexer that walks every block from genesis and stores every transaction and event. Their counts are exhaustive by construction.',
  'coverage.legend.why2':
    'This explorer reads a node directly instead: balances and nonce are live, immutable data such as verified sources is cached, and histories come from windowed scans or samples. Every page labels what it actually walked rather than implying completeness.',
  'coverage.legend.why3':
    'So a smaller number here usually means a smaller scan window or a coarser sample — not data missing from the chain. Check the page’s coverage badge to see which case you are in.',
} as const;

export type CoverageMessages = typeof coverage;
