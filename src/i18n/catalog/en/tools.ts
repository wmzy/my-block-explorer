// Tools domain: the all-tools index page and its card metadata.
// English stays byte-identical to the pre-i18n rendering.

export const tools = {
  'tools.pageTitle': 'Tools',
  'tools.pageInfo':
    'Every tool in this explorer on one page. Chain tools follow the chain you were browsing; admin tools are marked with a chip.',
  'tools.paletteHint':
    'On a keyboard? Press Ctrl/Cmd+K anywhere for the command palette — the cards below are the full list and the touch-friendly way in.',
  'tools.noChainRemembered':
    'No chain remembered yet — open any chain page first, then this card links there.',
  'tools.scopeNote': '{chain} · remembered chain',
  'tools.chainFallback': 'Chain {id}',
  'tools.adminBadge': 'admin',
  'tools.open': 'Open →',
  'tools.openAria': 'Open {title}',
  'tools.inPageNote': 'No separate page — see the description above for where this lives.',

  'tools.card.blocks.title': 'Blocks',
  'tools.card.blocks.description': 'Recent blocks with finality labels and details.',
  'tools.card.transactions.title': 'Transactions',
  'tools.card.transactions.description': 'Latest transactions with decoded method names.',
  'tools.card.pending.title': 'Pending',
  'tools.card.pending.description':
    'The node\'s own pending pool (txpool) — live RPC, honest unsupported state when the node keeps it private.',
  'tools.card.broadcast.title': 'Broadcast',
  'tools.card.broadcast.description':
    'Publish a locally signed raw transaction through the RPC this explorer uses for the chain, with a pre-flight decode.',
  'tools.card.contracts.title': 'Contracts',
  'tools.card.contracts.description':
    'Directory of contracts cached by this explorer — verified sources, storage layouts, event indexing.',
  'tools.card.tokens.title': 'Tokens',
  'tools.card.tokens.description':
    'Known tokens plus tokens opened in this browser, priced where DefiLlama resolves them.',
  'tools.card.charts.title': 'Charts',
  'tools.card.charts.description':
    'Daily charts sampled client-side from RPC — the page labels its own sampling basis.',
  'tools.card.watchlist.title': 'Watchlist',
  'tools.card.watchlist.description':
    'Saved addresses with live activity and optional webhook delivery — the watchlist section on the chain home page.',
  'tools.card.search.title': 'Search',
  'tools.card.search.description':
    'Cross-chain search through the backend index: addresses, blocks, transactions, tokens.',
  'tools.card.signatures.title': 'Signatures',
  'tools.card.signatures.description':
    'Resolve function selectors and event topic0 hashes (openchain-backed lookup).',
  'tools.card.coverage.title': 'Coverage legend',
  'tools.card.coverage.description':
    'What the live / cached-immutable / discovered / sampled chips on every page mean.',
  'tools.card.help.title': 'Help',
  'tools.card.help.description':
    'How this explorer works and what its data means — getting started, navigation and shortcuts, addresses, contracts, tokens, storage, RPC settings, a glossary and an FAQ.',
  'tools.card.sql.title': 'SQL console',
  'tools.card.sql.description':
    'Read-only, admin-gated queries against the explorer\'s main DuckDB (every chain\'s indexed rows). Not chain-scoped.',
  'tools.card.ops.title': 'Ops',
  'tools.card.ops.description':
    'Operator dashboard: storage sizes, indexing/watch/deep-scan status, rate limits and backup guidance. Opt-in admin tier.',
  'tools.card.backup.title': 'Backup & restore',
  'tools.card.backup.description':
    'Lives in the settings modal — open the ⚙️ RPC button in the top bar; backup & restore is a tab there. It is not a separate page.',
} as const;

export type ToolsMessages = typeof tools;
