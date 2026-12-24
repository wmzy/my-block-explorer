// W2 search domain: the header search box (SearchBox.tsx), the /search page
// (views/Search/index.tsx) and the degraded-result sentence (Search/degradedReasons.ts).
// English is the pre-i18n copy byte for byte — existing tests pin it. Notices that name
// the chain have a separate `…ThisChain` sentence: the old template interpolated the
// bare words "this chain" / "current chain", which would leave spaces around CJK
// characters in zh-CN.

export const search = {
  // Shared by the header search box and the /search page.
  'search.submit': 'Search',
  'search.backendUnreachable': 'Search unavailable — cannot reach the explorer backend',
  'search.failedFallback': 'Search failed',
  'search.ens.resolved': 'Resolved {name} → {address} on Ethereum',
  'search.ens.notFound': 'ENS name "{name}" not found (checked on Ethereum)',
  'search.ens.failed': 'ENS resolution failed for "{name}" — Ethereum RPC did not answer',
  'search.ens.noRpc':
    'ENS resolution unavailable for "{name}" — this explorer has no Ethereum RPC endpoint configured',

  // Header search box (SearchBox.tsx).
  'search.box.placeholder': 'Search on {chain}...',
  'search.box.placeholderCurrentChain': 'Search on current chain...',
  'search.box.notice.hashMiss': 'Hash not found on {chain} — it may exist on another network',
  'search.box.notice.hashMissThisChain':
    'Hash not found on this chain — it may exist on another network',
  'search.box.notice.blockMiss': 'Block not found on {chain} — it may exist on another network',
  'search.box.notice.blockMissThisChain':
    'Block not found on this chain — it may exist on another network',
  'search.box.notice.failed': 'Search failed on {chain} — a data source errored',
  'search.box.notice.failedThisChain': 'Search failed on this chain — a data source errored',
  'search.box.notice.unreachableFallback':
    'Search unavailable — cannot reach the explorer backend; direct RPC check of {chain} found no match (full cross-chain search requires the backend)',
  'search.box.notice.unreachableFallbackThisChain':
    'Search unavailable — cannot reach the explorer backend; direct RPC check of this chain found no match (full cross-chain search requires the backend)',
  'search.box.notice.chooseNetwork': 'Choose a network →',
  'search.box.ens.openOn': 'Open on {chain} →',
  'search.box.ens.openOnAlternate': 'on {chain} →',
  'search.box.history.title': 'Recent Searches',
  'search.box.history.clear': 'Clear',
  'search.box.history.remove': 'Remove {query} from history',

  // Degraded search results (views/Search/degradedReasons.ts). Unknown reason codes stay
  // dashes-spaced data; the quoted reasons are joined by `search.degraded.reasonJoin`.
  'search.degraded.message':
    'Search failed — a data source errored. The miss may not be final; try again.',
  'search.degraded.messageWithReasons':
    'Search failed — a data source errored ({reasons}). The miss may not be final; try again.',
  'search.degraded.reasonJoin': '{first}, {second}',
  'search.degraded.reason.blockLookup': 'block lookup',
  'search.degraded.reason.transactionLookup': 'transaction lookup',
  'search.degraded.reason.addressLookup': 'address lookup',
  'search.degraded.reason.searchItself': 'the search itself',

  // /search page (views/Search/index.tsx).
  'search.page.title': 'Blockchain Search',
  'search.page.placeholder': 'Enter address, tx hash, or block number...',
  'search.page.examples': 'Example searches:',
  'search.page.example.address': 'Address',
  'search.page.example.txHash': 'Tx Hash',
  'search.page.example.blockNumber': 'Block Number',
  'search.page.searchedOn': 'Searched on {chain}',
  'search.page.localContracts.title': 'Local contracts',
  'search.page.localContracts.note':
    'Matching your locally cached sources — open a contract page to cache more.',
  'search.page.localContracts.unnamed': 'Unnamed contract',
  'search.page.localContracts.verified': 'Verified',
  'search.page.localContracts.unverified': 'Unverified',
  'search.page.tokenHits.title': 'Known tokens & labels (curated)',
  'search.page.tokenHits.note':
    'Curated known tokens and your labels — not every token on this chain.',
  'search.page.tokenHits.knownToken': 'Known token',
  'search.page.tokenHits.label': 'Label',
  'search.page.noResultsOn': 'No results found on {chain}',
  'search.page.noResultsFor': 'No results found for "{query}"',
  'search.page.tryAnotherNetwork': 'Try another network',
  'search.page.ens.openOn': 'Open on {chain}',
  'search.page.ens.openOnAlternate': 'on {chain}',
  'search.page.picker.title.popular': 'Popular networks',
  'search.page.picker.title.select': 'Select Network',
  'search.page.picker.prompt': 'Please select a blockchain network to search:',
  'search.page.picker.filterPlaceholder': 'Filter networks by name, ID, or symbol...',
  'search.page.picker.noMatch':
    'No network here matches "{filter}". Other networks are not listed in this picker — open them directly at /chain/<chain-id>.',
  // No space after the colon: the pre-i18n JSX rendered `Chain ID:` and the id as
  // adjacent text nodes. Kept verbatim so the English output stays byte-identical.
  'search.page.picker.chainMeta': 'Chain ID:{id} • {symbol}',
} as const;

export type SearchMessages = typeof search;
