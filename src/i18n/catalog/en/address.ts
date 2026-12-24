// Address domain: the address page shell, overview card, label editor, coverage
// detail strings, section anchors, summary stats, cross-chain strip, known tokens
// and the transaction filter bar. English stays byte-identical to the pre-i18n
// rendering so existing assertions keep pinning the same copy.

export const address = {
  // Page header and top-level states.
  'address.title': 'Address Details',
  'address.error.invalidAddress': 'Invalid address',
  'address.loading': 'Loading address information...',
  'address.error.prefix': 'Error: {message}',
  'address.notice.indexedOffline':
    'Indexed address details are unavailable — the explorer\'s indexing backend is not connected; balance, nonce and the type classification below still come from the live chain RPC (per-source detail in the coverage badge above).',

  // Phishing warning — only rendered when a flag is present; never a safety claim.
  'address.phishing.warning':
    'Known phishing address — flagged by the Forta phishing dataset ({source}): {detail}. Do not send funds to this address.',
  'address.phishing.chainFallback': 'chain {chainId}',
  'address.phishing.unnamedTag': 'unnamed tag',
  'address.phishing.detailWithLabels': '{tag} ({labels})',

  // Section anchors (jump chips); the overview card title reuses the first one.
  'address.section.overview': 'Overview',
  'address.section.tokenHoldings': 'Token Holdings',
  'address.section.knownTokens': 'Known Tokens',
  'address.section.nftHoldings': 'NFT Holdings',
  'address.section.approvals': 'Approvals',
  'address.anchorNav.label': 'Jump to sections',

  // Per-source coverage detail lines (coverage badge).
  'address.coverage.realtime.failed':
    'Balance & nonce: the live RPC read failed — these values are unavailable right now',
  'address.coverage.realtime.loading': 'Balance & nonce: reading from the live chain RPC…',
  'address.coverage.realtime.live':
    'Balance & nonce: read live from the chain RPC at the latest block',
  'address.coverage.indexed.failed':
    'Indexed details (verification status, contract name, creation info): the explorer\'s indexing backend is not connected — these rows need it, while balance, nonce and the type classification still come from the live chain RPC',
  'address.coverage.indexed.loading':
    'Indexed details (verification status, contract name, creation info): loading from the explorer index…',
  'address.coverage.indexed.cached':
    'Indexed details (verification status, contract name, creation info): cached in the explorer\'s local index — not a live chain read',
  'address.coverage.window.lastBlocks': 'the last {count} blocks',
  'address.coverage.window.capped': 'a capped block window',
  'address.coverage.tx.failed':
    'Transaction history: the history search failed — retry from the Transactions tab',
  'address.coverage.tx.deferred':
    'Transaction history: scan deferred — it runs on demand from the Transactions tab',
  'address.coverage.tx.loading': 'Transaction history: heuristic scan running…',
  'address.coverage.tx.indexed':
    'Transaction history: indexed by {host} (external index source) — partial coverage; completeness cannot be verified locally',
  'address.coverage.tx.deepScanComplete':
    'Transaction history: complete (deep scan) — every block from genesis was walked verifying balance checkpoints, so no external transaction is missing (internal transfers and token transfers stay in their own tabs)',
  'address.coverage.tx.complete':
    'Transaction history: complete discovery asserted for external transactions — internal transfers (Internal Txns tab) and token transfers (Token Transfers tab) stay outside the scan',
  'address.coverage.tx.noOutgoing':
    'Transaction history: no outgoing transactions found (nonce is 0) — incoming activity is undetectable without a full indexer',
  'address.coverage.tx.indexerFallback':
    'Transaction history: external index source {host} failed — showing the heuristic RPC scan within {window} — token transfers and internal transfers live in their own tabs and are not included',
  'address.coverage.tx.heuristic':
    'Transaction history: external transactions discovered heuristically within {window} — token transfers and internal transfers live in their own tabs and are not included',
  'address.coverage.tx.searchFailed':
    'Transaction history: search timed out — temporarily unavailable, not an empty result',
  'address.coverage.tx.zeroBalance':
    'Transaction history: not scannable — the balance-history heuristic needs a non-zero balance, so incoming activity is invisible to it',
  'address.coverage.tx.none': 'Transaction history: no coverage from the discovery scan',
  'address.coverage.tx.unknownSource':
    'Transaction history: data source unknown (pre-coverage cache) — may be incomplete; verify on an external explorer',
  'address.coverage.transfers.failed': 'Token transfers: scan failed — see the Token Transfers tab',
  'address.coverage.transfers.notScanned':
    'Token transfers: not scanned yet — opt in from the Overview card or the Token Transfers tab',
  'address.coverage.transfers.loading': 'Token transfers: on-demand log scan running…',
  'address.coverage.transfers.discovered':
    'Token transfers: discovered by an on-demand log scan over a capped block window (ERC-20/721/1155)',
  'address.coverage.holdings.failed': 'Holdings & NFTs: unavailable — the transfers scan failed',
  'address.coverage.holdings.notComputed':
    'Holdings & NFTs: not computed yet — they aggregate the token-transfer scan',
  'address.coverage.holdings.loading': 'Holdings & NFTs: aggregating as the scan progresses…',
  'address.coverage.holdings.discovered':
    'Holdings & NFTs: NET aggregates over the discovered transfers — approximations, never a full-indexer holdings list',
  'address.coverage.labels.failed':
    'Labels: the explorer backend is unreachable — personal annotations are unavailable',
  'address.coverage.labels.loading': 'Labels: loading your saved annotation…',
  'address.coverage.labels.saved':
    'Labels: your personal annotations, stored in the explorer\'s local database (editable there, not chain data)',

  // Overview card.
  'address.field.address': 'Address',
  'address.field.label': 'Label',
  'address.field.balance': 'Balance',
  'address.field.tokenHoldings': 'Token Holdings (discovered)',
  'address.field.outgoingNonce': 'Outgoing Transactions (Nonce)',
  'address.field.type': 'Type',
  'address.field.contractName': 'Contract Name',
  'address.field.verificationStatus': 'Verification Status',
  'address.field.contract': 'Contract',
  'address.field.token': 'Token',
  'address.field.createdAtBlock': 'Created at Block',
  'address.field.contractCreator': 'Contract Creator',
  'address.field.proxyType': 'Proxy Type',
  'address.field.implementation': 'Implementation',
  'address.field.latestBlock': 'Latest Block',
  'address.field.lastUpdated': 'Last Updated',
  'address.field.externalTools': 'External Tools',
  'address.field.topHolders': 'Top Holders (discovered)',
  'address.value.loading': 'Loading...',
  'address.value.na': 'N/A',
  'address.balance.error': 'Error loading balance',
  'address.nonce.error': 'Error loading count',
  'address.nonce.hintTitle':
    'Transaction history is partially discovered — see the Transactions tab',
  'address.nonce.hintAria': 'About transaction history coverage',
  'address.type.delegated': 'Delegated EOA (EIP-7702)',
  'address.type.delegatedTitle': 'EIP-7702 delegation — code is executed by {target}',
  'address.type.delegateFallback': 'its delegate contract',
  'address.type.contract': 'Contract',
  'address.type.eoa': 'Externally Owned Account (EOA)',
  'address.type.unknown': 'Unknown',
  'address.verification.verified': 'Verified',
  'address.verification.partial': 'Partially Verified',
  'address.verification.unverified': 'Unverified',
  'address.link.readViaDelegate': 'Read via delegate →',
  'address.link.viewContract': 'View Contract Details →',
  'address.link.viewToken': 'View Token Details →',
  'address.link.viewTokenPage': 'View token page',
  'address.proxy.eip7702': 'EIP-7702 Delegated Account',
  'address.proxy.standard': 'Standard Proxy',
  'address.lastUpdated.value': 'Updated {time}',
  'address.tokenOverview.title': 'Token Overview',

  // Token holdings and top holders (both aggregate the discovered transfers scan).
  'address.action.scanTokenTransfers': 'Scan Token Transfers',
  'address.holdings.notScanned': 'Token transfers have not been scanned for this address.',
  'address.holdings.scanning': 'Scanning token transfers...',
  'address.holdings.scanFailed': 'Scan failed — see the Token Transfers tab.',
  'address.holdings.empty': 'No non-zero token holdings in the discovered transfers.',
  'address.holdings.estimatedValue': 'Estimated value {value}',
  'address.holdings.caveat': 'Based on discovered transfers — may be incomplete',
  'address.holdings.caveatPriced':
    'Based on discovered transfers — may be incomplete · valued at market price where available',
  'address.holders.notScanned':
    'Holders are discovered from token transfers — none have been scanned for this address yet.',
  'address.holders.empty': 'No holders discovered in the scanned transfers.',
  'address.holders.excluded': 'Non-ERC-20 rows excluded: {count}',
  'address.holdings.row.onChain': 'On-chain {verified} {discovered}',
  'address.holdings.row.discovered': 'discovered {amount}',
  'address.holdings.row.verified': '{amount} (on-chain verified)',
  'address.holdings.row.erc721': '{count} id(s)',
  'address.holdings.row.erc1155': 'ID {id} × {amount}',
  'address.holdings.row.standardUnresolved': '{amount} (standard unresolved)',

  // Discovered-summary row under the overview title.
  'address.summaryStats.firstSeen': 'First Seen',
  'address.summaryStats.lastSeen': 'Last Seen',
  'address.summaryStats.totalIn': 'Total In',
  'address.summaryStats.totalOut': 'Total Out',
  'address.summaryStats.block': 'Block {block}',
  'address.summaryStats.caveat': '◍ Over {scope} of the selected window — not lifetime totals.',
  'address.summaryStats.scope.newest': 'the newest {shown} of {total} discovered transactions',
  'address.summaryStats.scope.discovered': 'the {count} discovered transactions',

  // Activity card: tabs, toolbar and the external-transactions table.
  'address.activity.groupLabel': 'Recent activity',
  'address.tab.transactions': 'Transactions',
  'address.tab.transfers': 'Token Transfers',
  'address.tab.internal': 'Internal Txns',
  'address.action.refresh': 'Refresh',
  'address.action.exportCsv': 'Export CSV',
  'address.export.title': 'Download CSV',
  'address.export.waiting': 'Waiting for the transaction list to settle…',
  'address.export.listFailed': 'The transaction list failed — export follows the list',
  'address.export.noBackend': 'Backend not connected — export unavailable',
  'address.tx.externalOnlyNote':
    'This list covers external transactions only — internal transfers are traced in the Internal Txns tab, token transfers in the Token Transfers tab.',
  'address.tx.indexedBy':
    'Indexed by {host} — an external source, not the local RPC scan. Coverage is partial: the provider\'s completeness cannot be verified here.',
  'address.tx.indexerFallback':
    'External index source {host} failed — showing heuristic RPC results instead.',
  'address.tx.scanning': 'Scanning recent chain history...',
  // Hyphen (not em dash) and capitalisation are the pre-i18n copy.
  'address.tx.searchFailed':
    'Transaction search failed (timeout). History is temporarily unavailable - this is NOT an empty result.',
  'address.action.retrySearch': 'Retry search',
  'address.tx.zeroBalance.known': 'This address has sent {count} transactions (nonce).',
  'address.tx.zeroBalance.unknown':
    'This address has sent an unknown number of transactions (nonce unavailable).',
  'address.tx.zeroBalance.tail':
    '{head} Incoming activity cannot be scanned because the balance-history heuristic needs non-zero balance; token activity is never scanned.',
  'address.tx.noOutgoing':
    'No OUTGOING transactions found. Incoming transactions are undetectable without a full indexer — check an external explorer.',
  'address.tx.partialHistory':
    'Partial history - transactions are discovered heuristically (native-token transfers {window}). Token transfers and contract interactions may be missing.',
  'address.window.lastBlocks': 'within the last {count} blocks',
  'address.window.capped': 'within a capped block window',
  'address.action.searchDeeper': 'Search deeper',
  'address.tx.searchDeeperCapTitle': 'maximum RPC budget reached',
  'address.tx.emptyComplete': 'No transactions found',
  'address.tx.emptyIndexed': 'No transactions reported by {host}.',
  'address.tx.sourceUnknown':
    'Transaction data source unknown — history may be incomplete. Verify on an external explorer.',
  'address.tx.filterEmpty':
    'No discovered transactions in this window match the current filters. Filters narrow the discovered set — they never widen coverage.',
  'address.tx.pageEmpty': 'No transactions on this page',
  'address.tx.pageInfo': 'Page {page} of {total} • {phrase}',
  'address.tx.count.matching': '{count} matching discovered transactions',
  'address.tx.count.complete': '{count} transactions',
  'address.tx.count.discovered': 'At least {count} transactions discovered',
  'address.tx.col.txnHash': 'Txn Hash',
  'address.tx.col.block': 'Block',
  'address.tx.col.age': 'Age',
  'address.tx.col.direction': 'Direction',
  'address.tx.col.from': 'From',
  'address.tx.col.to': 'To',
  'address.tx.col.value': 'Value',
  'address.tx.col.status': 'Status',
  'address.tx.direction.in': 'IN',
  'address.tx.direction.out': 'OUT',
  'address.tx.direction.self': 'SELF',

  // Known tokens panel.
  'address.knownTokens.more': 'and {count} more →',
  'address.knownTokens.empty': 'None of the {count} checked known tokens are held.',
  // Lowercase start is the pre-i18n copy (the line follows the token rows).
  'address.knownTokens.caveat':
    'checked {count} known tokens — live balances, not a complete asset list',
  'address.knownTokens.baseUnitsTitle': '{amount} base units',
  'address.knownTokens.decimalsUnknownTitle': 'Token decimals unknown — raw value',

  // Cross-chain presence strip.
  'address.crossChain.label': 'Cross-chain presence',
  'address.crossChain.probingListLabel': 'Probing other networks',
  'address.crossChain.probing': 'Probing other networks…',
  'address.crossChain.onNetworks.one': 'On {count} other network',
  'address.crossChain.onNetworks.other': 'On {count} other networks',
  'address.crossChain.probingFailed': 'probing failed on {count}',
  'address.crossChain.noneDetected': 'No presence detected on {count} other networks',
  'address.crossChain.framing':
    'Detected presence on other networks (bounded probe — not a complete cross-chain history)',
  'address.crossChain.chipUnavailable': '{chain} · unavailable',

  // Invalid address page.
  'address.invalid.format':
    'Not a valid address format — expected 0x followed by 40 hexadecimal characters.',
  'address.invalid.checksum':
    'This address has an invalid checksum — its mixed-case form disagrees with the EIP-55 checksum. Copy the address from a trusted source, or use the all-lowercase form below.',
  'address.invalid.openLowercase': 'Open the all-lowercase form →',

  // Label / note editor row.
  'address.label.addAction': '+ add label or note',
  'address.label.unavailable': 'Label unavailable',
  'address.label.placeholder.label': 'Label (optional)',
  'address.label.inputAria': 'Address label',
  'address.label.placeholder.note': 'Note (optional)',
  'address.label.noteInputAria': 'Address label note',
  'address.label.reason.empty': 'Enter a label or a note',
  'address.label.reason.labelTooLong': 'Label must be at most {max} characters after trimming',
  'address.label.reason.noteTooLong': 'Note must be at most {max} characters',
  'address.label.saveTitle': 'Save the label',
  'address.label.action.save': 'Save',
  'address.label.action.cancel': 'Cancel',
  'address.label.action.remove': 'Remove',
  'address.label.removeTitle': 'Remove the saved annotation',
  'address.label.adminTokenHint': 'Set the admin token in ⚙ RPC settings to edit labels',
  'address.label.saveErrorFallback': 'Failed to save label',
  'address.label.moveLegacyAction': 'Move browser-only note here',
  'address.label.moveLegacyTitle':
    'Move the browser-only note into this explorer\'s annotation row',
  'address.label.noteAria': 'This annotation has a note',
  'address.label.builtin': 'built-in',
  'address.label.builtinTitle': 'Bundled with the explorer — edit or delete to make it yours',
  'address.label.pack': 'public pack',
  'address.label.packTitle': 'From an installed public label pack — edit to make it yours',
  'address.label.updated': 'updated {time}',
  'address.label.editAria': 'Edit label',
} as const;

export type AddressMessages = typeof address;
