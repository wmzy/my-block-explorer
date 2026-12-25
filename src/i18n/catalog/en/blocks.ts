// Blocks domain: the blocks list, block detail (summary, withdrawals, prev/next nav),
// and the block's internal-transactions section plus the internal-txns components it
// shares with the address surface. English stays byte-identical to the pre-i18n
// rendering so the existing page tests keep pinning the same copy.

export const blocks = {
  'blocks.badge.finalized': 'Finalized',
  'blocks.badge.safe': 'Safe',
  'blocks.badge.testnet': 'Testnet',
  'blocks.validatorNotExposed': 'Validator not exposed by this chain’s RPC',

  'blocks.list.fetchFailed': 'Failed to fetch blocks',
  'blocks.list.empty': 'No blocks found',
  'blocks.list.pageLatest': 'Latest block: {block}',
  'blocks.list.reachedGenesis': 'Reached genesis',
  'blocks.list.newer': 'Newer',
  'blocks.list.older': 'Older',

  // Column headers (list) and summary field labels (detail) share one vocabulary.
  'blocks.field.block': 'Block',
  'blocks.field.age': 'Age',
  'blocks.field.txn': 'Txn',
  'blocks.field.gasUsed': 'Gas Used',
  'blocks.field.miner': 'Miner',
  'blocks.field.blockNumber': 'Block Number',
  'blocks.field.blockHash': 'Block Hash',
  'blocks.field.parentHash': 'Parent Hash',
  'blocks.field.timestamp': 'Timestamp',
  'blocks.field.slotEpoch': 'Slot / Epoch',
  'blocks.field.gasLimit': 'Gas Limit',
  'blocks.field.baseFee': 'Base Fee Per Gas',
  'blocks.field.burntFees': 'Burnt Fees',
  'blocks.field.blobGasUsed': 'Blob Gas Used',
  'blocks.field.excessBlobGas': 'Excess Blob Gas',
  'blocks.field.txCount': 'Transaction Count',
  'blocks.field.blockSize': 'Block Size',
  'blocks.field.difficulty': 'Difficulty',
  'blocks.field.extraData': 'Extra Data',

  'blocks.nav.label': 'Block navigation',
  'blocks.nav.prev': 'Prev',
  'blocks.nav.next': 'Next',
  'blocks.nav.prevTitle': 'Previous block',
  'blocks.nav.genesisTitle': 'Genesis block',
  'blocks.nav.nextTitle': 'Next block',
  'blocks.nav.nextUnknownTitle': 'Chain head unknown — the next block may not exist yet',
  'blocks.nav.headTitle': 'Chain head',

  'blocks.detail.title': 'Block #{number}',
  'blocks.detail.invalidNumber':
    'Invalid block number: "{value}" is not a decimal block number (expected a number like 18000001).',
  'blocks.detail.loading': 'Loading block information...',
  'blocks.detail.checking': 'Checking whether this block exists yet...',
  'blocks.detail.notYet':
    'Block {requested} does not exist yet. The chain is currently at block {latest}.',
  'blocks.detail.checkAgain': 'Check again',
  'blocks.detail.viewLatest': 'View latest block',
  'blocks.detail.viewList': 'View blocks list',
  'blocks.detail.pollStopped':
    'Automatic checking stopped after 5 minutes of waiting — use “Check again” to keep probing.',
  'blocks.detail.fetchFailed': 'Failed to fetch block information',
  'blocks.detail.cardTitle': 'Block Details',
  'blocks.detail.slotEpochTitle': 'Derived from the block timestamp — may be off by one slot',
  'blocks.detail.slotEpochValue': '{slot} · epoch {epoch}',
  'blocks.detail.blobGasValue': '{gas} ({count} blobs)',
  'blocks.detail.viewTransactions': 'View {count} Transactions →',
  'blocks.detail.bytes': '{count} bytes',
  'blocks.detail.rawJsonTitle': 'Raw JSON',
  'blocks.detail.rawJsonWithTxs': 'Block (with transactions)',
  'blocks.detail.rawJsonHeader': 'Block header (without transactions)',

  'blocks.withdrawals.title': 'Withdrawals ({count})',
  'blocks.withdrawals.validator': 'Validator',
  'blocks.withdrawals.address': 'Address',
  'blocks.withdrawals.amount': 'Amount',

  'blocks.internalTxns.title': 'Internal Transactions (traced)',
  'blocks.internalTxns.scopeNote':
    'traced on demand from this node\'s debug API — internal calls only, not indexer data',
  'blocks.internalTxns.zeroTxs':
    'This block contains no transactions — internal calls only exist inside transactions, so there is nothing to trace.',
  'blocks.internalTxns.fetchingList': 'Fetching the block\'s transaction list...',
  'blocks.internalTxns.fetchListFailed': 'Failed to fetch this block\'s transactions from the RPC.',
  'blocks.internalTxns.blockTxListUnusable':
    'the block payload did not carry a usable transaction list',
  'blocks.internalTxns.summary': '{calls} {callUnit} across {txs} {txUnit}',
  'blocks.internalTxns.unit.call.one': 'internal call',
  'blocks.internalTxns.unit.call.other': 'internal calls',
  'blocks.internalTxns.unit.tracedTx.one': 'traced transaction',
  'blocks.internalTxns.unit.tracedTx.other': 'traced transactions',
  'blocks.internalTxns.unit.traceFailure.one': 'trace failure',
  'blocks.internalTxns.unit.traceFailure.other': 'trace failures',
  'blocks.internalTxns.counted': '{count} {unit}',
  'blocks.internalTxns.capLabel': 'first {traced} of {total} transactions traced',
  'blocks.internalTxns.capNote': '{label} — the rest of the block was not traced.',
  'blocks.internalTxns.badge.truncated': 'truncated',
  'blocks.internalTxns.badge.failed': 'failed',
  'blocks.internalTxns.emptyAlert':
    'No internal calls in the traced transactions — plain transfers leave no nested frames. This is the on-demand sweep\'s result over a bounded slice of the block, not an indexer claim that the block has none.',
  'blocks.internalTxns.col.type': 'Type',
  'blocks.internalTxns.col.from': 'From',
  'blocks.internalTxns.col.to': 'To',
  'blocks.internalTxns.col.value': 'Value',
  'blocks.internalTxns.col.selector': 'Selector',
  'blocks.internalTxns.col.depth': 'Depth',
  'blocks.internalTxns.rowError': 'error: {message}',
  'blocks.internalTxns.rowRevert': 'revert: {reason}',
  'blocks.internalTxns.notReported': 'not reported',
  'blocks.internalTxns.retryFailed': 'Retry failed traces',
  'blocks.internalTxns.truncatedListNote':
    'Row or depth limits were hit — this list is truncated, not exhaustive.',
  'blocks.internalTxns.unsupported':
    'Internal transaction tracing is not supported by this RPC — the endpoint does not implement {method}. Nothing was traced.',
} as const;

export type BlocksMessages = typeof blocks;
