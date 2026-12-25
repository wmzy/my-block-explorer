// Document title and share-meta descriptions (W6). The server-side og-meta middleware
// still renders the English default; the browser's DocumentTitle re-derives in the
// active locale. English stays byte-identical to the pre-i18n rendering.

export const meta = {
  'meta.searchWithChain': 'Search · {chain}',
  'meta.searchNoChain': 'Search · Explorer',
  'meta.dataCoverage': 'Data Coverage — {app}',
  'meta.tools': 'Tools — {app}',
  'meta.help': 'Help — {app}',
  'meta.helpTopic': '{topic} — {app}',

  'meta.chainHome': '{chain} Explorer',
  'meta.chainBlocks': '{chain} Blocks',
  'meta.chainTransactions': '{chain} Transactions',
  'meta.chainPending': 'Pending Transactions · {chain}',
  'meta.chainContracts': '{chain} Contracts',
  'meta.chainCharts': '{chain} Charts',
  'meta.block': 'Block #{n} · {chain}',
  'meta.tx': 'Tx {hash} · {chain}',
  'meta.address': 'Address {hash} · {chain}',
  'meta.token': 'Token {hash} · {chain}',
  'meta.contract': 'Contract {hash} · {chain}',
  'meta.chainFallback': 'the chain',

  'meta.desc.fallback':
    'A modern blockchain explorer for Ethereum and compatible networks — blocks, transactions, addresses and contracts.',
  'meta.desc.searchChain':
    'Search blocks, transactions, addresses and contracts on {chain}.',
  'meta.desc.searchAll':
    'Search blocks, transactions, addresses and contracts across chains.',
  'meta.desc.coverage':
    'What the data-coverage levels — live, cached, discovered, sampled, partial and unavailable — mean in this explorer, and why its numbers can differ from full-indexer explorers.',
  'meta.desc.tools':
    'Every tool this explorer ships on one page — chain pages, search, signatures, the SQL console, the ops dashboard and where to find backup & restore.',
  'meta.desc.chainHome':
    'Explore {chain}: latest blocks, transactions, gas and chain stats.',
  'meta.desc.blocks': 'Browse the latest blocks on {chain}.',
  'meta.desc.transactions': 'Browse the latest transactions on {chain}.',
  'meta.desc.pending':
    'Pending (unconfirmed) transactions in this node\'s transaction pool on {chain}.',
  'meta.desc.contracts': 'Browse the explorer\'s cached contracts on {chain}.',
  'meta.desc.charts':
    'Daily chain charts for {chain} — blocks per day, block time, gas usage and gas prices (sampled from RPC).',
  'meta.desc.block':
    'View block #{n} on {chain} — transactions, gas used and more.',
  'meta.desc.tx':
    'View transaction {hash} on {chain} — block, gas, status and decoded calls.',
  'meta.desc.address':
    'View address {hash} on {chain} — balance, nonce, transactions and token holdings.',
  'meta.desc.token':
    'View token {hash} on {chain} — overview, transfers, holders and mint/burn totals.',
  'meta.desc.contract':
    'View contract {hash} on {chain} — source, ABI, events and interaction.',
} as const;

export type MetaMessages = typeof meta;
