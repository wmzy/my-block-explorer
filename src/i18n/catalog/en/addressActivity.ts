// Address activity domain: token transfers, internal transactions, NFT holdings,
// approvals and balance history panels on the address page. English stays
// byte-identical to the pre-i18n rendering so the existing panel tests keep
// pinning the same copy.

export const addressActivity = {
  // Token transfers panel: scan-mode toggle (token contracts) and standard filter.
  'addressActivity.tokenTransfers.modeGroupLabel': 'Token transfers scan mode',
  'addressActivity.tokenTransfers.mode.token': 'Transfers of this token',
  'addressActivity.tokenTransfers.mode.tokenTitle': 'Transfers emitted by this token contract',
  'addressActivity.tokenTransfers.mode.participant': 'Transfers involving this address',
  'addressActivity.tokenTransfers.mode.participantTitle':
    'Transfers where this address is sender or recipient',
  'addressActivity.tokenTransfers.standardGroupLabel': 'Token transfers standard filter',
  'addressActivity.tokenTransfers.standard.all': 'All',
  'addressActivity.tokenTransfers.standard.erc20': 'ERC-20',
  'addressActivity.tokenTransfers.standard.erc721': 'ERC-721',
  'addressActivity.tokenTransfers.standard.erc1155': 'ERC-1155',
  'addressActivity.tokenTransfers.standard.erc1155Batch': 'ERC-1155 Batch',
  'addressActivity.tokenTransfers.standard.erc20Or721': 'ERC-20/721',

  // Token transfers panel: loading, scan coverage and honesty notices.
  'addressActivity.tokenTransfers.scanning': 'Scanning token transfers...',
  'addressActivity.tokenTransfers.loadingPage': 'Loading page...',
  'addressActivity.tokenTransfers.scanned': 'Scanned {time}',
  'addressActivity.tokenTransfers.invalidAddress':
    'Token transfers cannot be scanned for this address — see the address notice on this page.',
  'addressActivity.tokenTransfers.windowBlocks': '{count} blocks',
  // Stands in for "{count} blocks" when the scan window size is unknown.
  'addressActivity.tokenTransfers.windowCappedBlocks': 'capped blocks',
  'addressActivity.tokenTransfers.partialEmpty':
    'Scan budget exhausted after the last {window} — no token transfers found within that range. This is not proof that none exist.',
  'addressActivity.tokenTransfers.partial':
    'Partial coverage — the scan budget ran out after the last {window}; older token transfers may be missing.',
  'addressActivity.tokenTransfers.searchDeeper': 'Search deeper',
  'addressActivity.tokenTransfers.searchDeeperCapTitle': 'maximum RPC budget reached',
  'addressActivity.tokenTransfers.completeWindow': 'Scanned within the last {window} blocks.',
  'addressActivity.tokenTransfers.empty': 'No token transfers found',
  'addressActivity.tokenTransfers.sourceUnknown':
    'Token transfer data source unknown — scan coverage for this address is unknown, so this is not proof that none exist. Verify on an external explorer.',
  'addressActivity.tokenTransfers.indexContractEvents':
    'Index this contract\'s events for full history →',
  'addressActivity.tokenTransfers.noStandardTransfers': 'No {standard} transfers on this page',
  'addressActivity.tokenTransfers.emptyPage': 'No transfers on this page',

  // Token transfers panel: table headers and row cells.
  'addressActivity.tokenTransfers.timestampTitle': 'Timestamps are not available for scan results',
  'addressActivity.tokenTransfers.timestampLegend':
    'Timestamps are not available for scan results.',
  'addressActivity.tokenTransfers.col.txHash': 'Tx Hash',
  'addressActivity.tokenTransfers.col.block': 'Block',
  'addressActivity.tokenTransfers.col.age': 'Age',
  'addressActivity.tokenTransfers.col.direction': 'Direction',
  'addressActivity.tokenTransfers.col.token': 'Token',
  'addressActivity.tokenTransfers.col.standard': 'Standard',
  'addressActivity.tokenTransfers.col.from': 'From',
  'addressActivity.tokenTransfers.col.to': 'To',
  'addressActivity.tokenTransfers.col.amount': 'Amount',
  'addressActivity.tokenTransfers.direction.noneTitle':
    'The viewed token contract emitted this log; it is neither sender nor recipient',
  'addressActivity.tokenTransfers.direction.selfTitle': 'Sent to itself — the balance is unchanged',
  'addressActivity.tokenTransfers.direction.self': 'SELF',
  'addressActivity.tokenTransfers.direction.in': 'IN',
  'addressActivity.tokenTransfers.direction.out': 'OUT',
  'addressActivity.tokenTransfers.amount.tokenId': 'ID {id}',
  'addressActivity.tokenTransfers.amount.tokenIdUnknown': 'ID ?',
  'addressActivity.tokenTransfers.amount.idsUnknown': '{value} IDs',
  'addressActivity.tokenTransfers.amount.idBatch': 'ID {id} +{more} more',
  'addressActivity.tokenTransfers.amount.tokenIdValue': 'Token ID {value} {symbol}',

  // Transaction filter bar.
  'addressActivity.filter.toggle': 'Filters',
  'addressActivity.filter.field.from': 'From',
  'addressActivity.filter.field.to': 'To',
  'addressActivity.filter.field.min': 'Min value',
  'addressActivity.filter.field.max': 'Max value',
  'addressActivity.filter.field.method': 'Method (selector)',
  'addressActivity.filter.weiPlaceholder': 'wei, e.g. 1000000000000000000',
  'addressActivity.filter.weiHint': 'Amounts are in wei — 1 native unit = 10^18 wei.',
  'addressActivity.filter.methodHint': '4-byte selector, e.g. 0xa9059cbb',
  'addressActivity.filter.scope':
    'Filters apply within the discovered transactions of the selected window — not a new scan.',
  'addressActivity.filter.apply': 'Apply',
  'addressActivity.filter.clear': 'Clear',
  'addressActivity.filter.fixFirst': 'Fix the invalid fields first',
  'addressActivity.filter.error.addressFormat':
    'Invalid address format — expected 0x followed by 40 hex characters',
  'addressActivity.filter.error.addressChecksum':
    'Invalid address checksum — paste it in all lowercase to retry',
  'addressActivity.filter.error.amount': 'Invalid amount — wei must be a non-negative whole number',
  'addressActivity.filter.error.selector':
    'Invalid selector — expected 0x followed by 8 hex characters',

  // Internal transactions panel: scope note, depth control and deep-scan records.
  'addressActivity.internalTxns.scopeNote':
    'Internal transfers are traced on demand with {method} over the first {depth} discovered transactions of the selected window — not full indexing, and discovery itself is heuristic.',
  'addressActivity.internalTxns.scopeNoteWithDeeper':
    'Internal transfers are traced on demand with {method} over the first {depth} discovered transactions of the selected window (the window holds {count} — more than the depth covers) — not full indexing, and discovery itself is heuristic.',
  'addressActivity.internalTxns.traceDepth': 'Trace depth',
  'addressActivity.internalTxns.recordsUnavailable': 'Deep-scan records are unavailable right now',
  'addressActivity.internalTxns.recordsTitle': 'Deep scan records',
  'addressActivity.internalTxns.recordsScope':
    'recorded while deep-scanning blocks where this address changed — internal calls to this address inside unrelated transactions in non-scanned blocks are not included',
  'addressActivity.internalTxns.recordsShowing': 'Showing {shown} of {total}',
  'addressActivity.internalTxns.badge.reverted': 'reverted',

  // Internal transactions panel: loading, error and honesty states.
  'addressActivity.internalTxns.scanningHistory': 'Scanning recent chain history...',
  'addressActivity.internalTxns.txListFailed':
    'The discovered transaction list failed ({error}) — internal tracing follows that list.',
  'addressActivity.internalTxns.nothingToTrace':
    'No discovered transactions in the current window — there is nothing to trace. Internal transfers live inside transactions, so an empty discovered set cannot say anything about them.',
  'addressActivity.internalTxns.noInternalTransfers':
    'No internal transfers found in the traced transactions. Only transactions the heuristic discovered were traced — this is not a claim that the address has none.',

  // Internal transactions panel: summary line and table.
  'addressActivity.internalTxns.summary': '{rows} {rowUnit} across {traced} {txUnit}',
  'addressActivity.internalTxns.unit.internalTransfer.one': 'internal transfer',
  'addressActivity.internalTxns.unit.internalTransfer.other': 'internal transfers',
  'addressActivity.internalTxns.unit.tracedTx.one': 'traced transaction',
  'addressActivity.internalTxns.unit.tracedTx.other': 'traced transactions',
  'addressActivity.internalTxns.scope.first': 'Traced the first {count} discovered transactions',
  'addressActivity.internalTxns.scope.page':
    'Traced {count} discovered transactions (page {page} of the discovered set)',
  'addressActivity.internalTxns.col.parentTx': 'Parent Tx',
  'addressActivity.internalTxns.col.tx': 'Tx',
  'addressActivity.internalTxns.col.type': 'Type',
  'addressActivity.internalTxns.col.from': 'From',
  'addressActivity.internalTxns.col.to': 'To',
  'addressActivity.internalTxns.col.value': 'Value',
  'addressActivity.internalTxns.col.depth': 'Depth',
  'addressActivity.internalTxns.col.status': 'Status',
  'addressActivity.internalTxns.notReported': 'not reported',

  // NFT holdings panel.
  'addressActivity.nftHoldings.title': 'NFT Holdings (discovered)',
  'addressActivity.nftHoldings.standard.erc721': 'ERC-721',
  'addressActivity.nftHoldings.standard.erc1155': 'ERC-1155',
  'addressActivity.nftHoldings.erc721Count': '{count} token {unit}',
  'addressActivity.nftHoldings.erc1155Count': '{count} {unit} · {total} units total',
  'addressActivity.nftHoldings.unit.tokenId.one': 'id',
  'addressActivity.nftHoldings.unit.tokenId.other': 'ids',
  'addressActivity.nftHoldings.unit.id.one': 'id',
  'addressActivity.nftHoldings.unit.id.other': 'ids',
  'addressActivity.nftHoldings.tokenAlt': 'token {id}',
  'addressActivity.nftHoldings.metadataUnavailable': 'metadata unavailable',
  'addressActivity.nftHoldings.more': '+{count} more',
  'addressActivity.nftHoldings.lastActivityBlock': 'last activity block {block}',
  'addressActivity.nftHoldings.dataInconsistent':
    'more units sent than received within the window — affected ids shown as not held',
  'addressActivity.nftHoldings.showingItems': 'showing first {shown} of {total} held items',
  'addressActivity.nftHoldings.unclassified.one':
    '{count} transfer with unresolved token standard (ERC-20 vs ERC-721) excluded.',
  'addressActivity.nftHoldings.unclassified.other':
    '{count} transfers with unresolved token standard (ERC-20 vs ERC-721) excluded.',
  'addressActivity.nftHoldings.caveat':
    'Discovered from the scanned transfer window — may be incomplete.',

  // Balance history chart panel.
  'addressActivity.balanceHistory.title': 'Balance over time (discovered)',
  'addressActivity.balanceHistory.txBadge': '{count} tx',
  'addressActivity.balanceHistory.chartLabel':
    'Balance over time from {count} discovered transactions',
  'addressActivity.balanceHistory.fact.now': 'Now',
  'addressActivity.balanceHistory.fact.low': 'Low',
  'addressActivity.balanceHistory.fact.high': 'High',
  'addressActivity.balanceHistory.searchedWindow': 'Searched the most recent {count} blocks',
  'addressActivity.balanceHistory.caveat.computed':
    'Computed from discovered transactions — may be incomplete.',
  'addressActivity.balanceHistory.caveat.residualGap':
    'Discovered changes do not reconcile with the live balance — balance before the oldest discovered transaction is unknown.',
  'addressActivity.balanceHistory.caveat.notAnchored':
    'Live balance unavailable — showing discovered change only, not absolute balance.',
  'addressActivity.balanceHistory.caveat.truncated':
    'Showing the newest {shown} of {total} discovered transactions.',
  'addressActivity.balanceHistory.empty.zeroBalance': 'Balance is zero — nothing to chart.',
  'addressActivity.balanceHistory.empty.noOutgoing':
    'No outgoing transactions; incoming activity cannot be scanned.',
  'addressActivity.balanceHistory.empty.searchFailed': 'History scan failed — nothing discovered.',
  'addressActivity.balanceHistory.empty.default': 'No discovered transactions to chart.',
  'addressActivity.balanceHistory.unavailableWithReason': 'Balance history unavailable — {reason}.',
  'addressActivity.balanceHistory.unavailable': 'Balance history unavailable.',
  'addressActivity.balanceHistory.tick.unknownHistory':
    'Unknown history — balance before the oldest discovered transaction (block #{block}) is unknown',
  'addressActivity.balanceHistory.tick.estimated':
    'Estimated balance before the oldest discovered transaction (block #{block}) — unknown',
  'addressActivity.balanceHistory.tick.derived':
    'Derived balance before the oldest discovered transaction (block #{block})',
  'addressActivity.balanceHistory.tick.discoveredChange':
    'Discovered change before the oldest discovered transaction (block #{block}) — not an absolute balance',
  'addressActivity.balanceHistory.tick.current': 'Current balance — {amount}',
  'addressActivity.balanceHistory.tick.block': 'Block #{block} — {amount}',

  // Approvals panel: header and toolbar.
  'addressActivity.approvals.title': 'Approvals (discovered)',
  'addressActivity.approvals.scannedAt': 'Scanned at {time}',
  'addressActivity.approvals.scanLabel': 'Approvals scan',
  'addressActivity.approvals.manageOnRevoke': 'Manage on revoke.cash ↗',
  'addressActivity.approvals.degraded.one':
    'Discovered {count} approval, but current allowances could not be read from this RPC.',
  'addressActivity.approvals.degraded.other':
    'Discovered {count} approvals, but current allowances could not be read from this RPC.',
  'addressActivity.approvals.empty.scanFailed':
    'The approval scan failed — no approvals could be discovered.',
  'addressActivity.approvals.empty.partial':
    'No approvals discovered before the scan stopped — this is not proof of absence.',
  'addressActivity.approvals.empty.complete':
    'No ERC-20 approvals found in the scanned window — and no ERC-721 or ERC-1155 approvals either.',

  // Approvals panel: tables and row cells.
  'addressActivity.approvals.col.token': 'Token',
  'addressActivity.approvals.col.kind': 'Kind',
  'addressActivity.approvals.col.spender': 'Spender / Operator',
  'addressActivity.approvals.col.tokenId': 'Token ID',
  'addressActivity.approvals.col.allowance': 'Allowance / Scope',
  'addressActivity.approvals.col.block': 'Block',
  'addressActivity.approvals.col.tx': 'Tx',
  'addressActivity.approvals.col.value': 'Value',
  'addressActivity.approvals.kind.erc20': 'ERC-20',
  'addressActivity.approvals.kind.erc721': 'ERC-721',
  'addressActivity.approvals.kind.erc1155': 'ERC-1155',
  'addressActivity.approvals.allowance.erc721': 'Approved',
  'addressActivity.approvals.allowance.erc721Title':
    'getApproved(tokenId) still names this spender (read at the scan\'s head block)',
  'addressActivity.approvals.allowance.erc1155': 'All token IDs',
  'addressActivity.approvals.allowance.erc1155Title':
    'isApprovedForAll(owner, operator) read true at the scan\'s head block — the operator may move every token id of this contract',
  'addressActivity.approvals.allowance.max': 'Max',
  'addressActivity.approvals.allowance.rawTitle': 'Token decimals unknown — raw value',
  'addressActivity.approvals.operatorTitle': 'Operator {address}',
  'addressActivity.approvals.spenderTitle': 'Spender {address}',
  'addressActivity.approvals.revoke': 'Revoke',
  'addressActivity.approvals.nothingToRevokeTitle':
    'Nothing to revoke — the current read shows no live approval',
  'addressActivity.approvals.history.noValueTitle':
    'Not a valued grant — ERC-721 token approvals and ERC-1155 operator approvals have no amount',

  // Approvals panel: caveats, history and unavailable states.
  'addressActivity.approvals.history.title': 'Approval history',
  'addressActivity.approvals.caveat.discovered':
    'Discovered from the scanned window; current values read at the latest block.',
  'addressActivity.approvals.caveat.window':
    'Approval logs searched over the most recent {count} blocks.',
  'addressActivity.approvals.caveat.truncated':
    'Showing the first 100 of {total} discovered approvals.',
  'addressActivity.approvals.caveat.partial':
    'The scan stopped before covering the whole window — older approvals may be missing.',
  'addressActivity.approvals.caveat.scanFailed':
    'The scan aborted partway — approvals older than the failure point may be missing.',
  'addressActivity.approvals.caveat.omitted':
    'Approvals whose current read says no longer live are omitted (a zero ERC-20 allowance, a revoked ERC-721 token approval or ERC-1155 operator).',
  'addressActivity.approvals.history.caveat.raw':
    'Raw approval events from the same scanned window — this is not a complete approval history.',
  'addressActivity.approvals.history.caveat.truncated':
    'Showing the first 200 events; older ones were dropped.',
  'addressActivity.approvals.history.caveat.values':
    'Values are as granted at the time, not current allowances; ERC-20 revocations appear with a value of 0.',
  'addressActivity.approvals.unavailableWithReason': 'Approvals unavailable — {reason}.',
  'addressActivity.approvals.unavailable': 'Approvals unavailable.',
} as const;

export type AddressActivityMessages = typeof addressActivity;
