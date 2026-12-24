// W2 command palette domain (CommandPalette.tsx). An action title that names the same
// section as a top-nav link reuses its `nav.*` key (one label per section); the global
// Search action uses `search.submit`. English is the pre-i18n copy byte for byte —
// existing tests pin it (dialog / input / listbox names, admin chip, empty state).

export const palette = {
  'palette.dialog.label': 'Command palette',
  'palette.input.placeholder': 'Jump to a page or tool…',
  'palette.input.label': 'Search actions',
  'palette.listbox.label': 'Actions',
  'palette.adminChip.text': 'admin',
  'palette.adminChip.title': 'Admin-gated — requires the server\'s admin token where configured',
  'palette.empty': 'No matching action — the Tools page lists every tool.',
  'palette.footnote': '↑ ↓ move · Enter open · Esc close',

  'palette.action.blocks.hint': 'Latest blocks on {chain}',
  'palette.action.transactions.hint': 'Recent transactions on {chain}',
  'palette.action.pending.hint': 'The node\'s pending pool on {chain} (live RPC)',
  'palette.action.broadcast.hint': 'Publish a signed raw transaction on {chain}',
  'palette.action.contracts.hint': 'Cached verified-contract directory on {chain}',
  'palette.action.tokens.hint': 'Token directory on {chain}',
  'palette.action.charts.hint': 'Daily charts sampled from RPC on {chain}',
  'palette.action.search.hint': 'Cross-chain search through the backend index',
  'palette.action.signatures.title': 'Signatures',
  'palette.action.signatures.hint': 'Resolve function selectors and event topic0 hashes',
  'palette.action.tools.hint': 'Every tool on one page (the touch-friendly hub)',
  'palette.action.help.hint': 'How this explorer works: topics, shortcuts, glossary, FAQ',
  'palette.action.coverage.title': 'Coverage legend',
  'palette.action.coverage.hint': 'What the live / cached / sampled chips mean',
  'palette.action.sql.title': 'SQL console',
  'palette.action.sql.hint': 'Read-only admin-gated queries against the explorer\'s DuckDB',
  'palette.action.ops.hint': 'Operator dashboard: storage, indexing, watch, rate limits',
  'palette.action.theme.title': 'Toggle theme',
  'palette.action.theme.hint': 'Cycle Light → Dark → System',
} as const;

export type PaletteMessages = typeof palette;
