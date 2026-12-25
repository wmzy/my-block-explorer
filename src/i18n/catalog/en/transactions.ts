// W2 transactions core domain: the transactions list (with the shared method column), the
// pending-transactions page, the transaction-detail shell (summary grid, blob rows, raw JSON
// appendix) and the call-trace card.
//
// English is the pre-i18n rendering byte for byte so the existing page tests keep pinning the same
// copy. Hashes, addresses, selectors, method/event names, trace error strings, ABI-source labels and
// EIP identifiers are data or identifiers and stay as they are in both locales.

export const transactions = {
  // Column headers and summary labels shared by the list, the pending table and the detail grid.
  'transactions.field.txnHash': 'Txn Hash',
  'transactions.field.hash': 'Transaction Hash',
  'transactions.field.ageUnavailable': 'N/A',
  'transactions.field.confirmations': 'Confirmations',
  'transactions.field.transactionIndex': 'Transaction Index',
  'transactions.field.valueUnit': 'Value Unit',
  'transactions.field.transactionFee': 'Transaction Fee',
  'transactions.field.gasPrice': 'Gas Price',
  'transactions.field.maxFeePerGas': 'Max Fee Per Gas',
  'transactions.field.maxPriorityFeePerGas': 'Max Priority Fee Per Gas',
  'transactions.field.maxFeePerBlobGas': 'Max Fee Per Blob Gas',
  'transactions.field.blobVersionedHashes': 'Blob Versioned Hashes',
  'transactions.field.blobPayloads': 'Blob Payloads',
  'transactions.field.effectiveGasPrice': 'Effective Gas Price',
  'transactions.field.transactionType': 'Transaction Type',
  'transactions.field.createdContract': 'Created Contract',

  // Transactions list.
  'transactions.list.titleAnchored': 'Transactions · anchored at Block #{block}',
  'transactions.list.showLatest': 'Show latest',
  'transactions.list.notice.invalidBlock':
    'Invalid block parameter ignored — showing latest transactions',
  'transactions.list.notice.futureAnchor':
    'Anchor block {block} has not been produced yet — showing nearest earlier transactions',
  'transactions.list.fetchFailed': 'Failed to fetch transactions',
  'transactions.list.empty.scannedRange':
    'No transactions in the scanned range — go older to continue',
  'transactions.list.empty.none': 'No transactions found',

  // Method column.
  'transactions.method.noInputData': 'No input data',
  'transactions.method.noSelector': 'Input data has no valid 4-byte selector',
  'transactions.method.creationTitle':
    'Contract creation — input is deployment code, not a method call',
  'transactions.method.creation': 'Contract Creation',

  // Pending transactions page.
  'transactions.pending.title': 'Pending Transactions',
  'transactions.pending.broadcastLink': 'Broadcast a signed transaction →',
  'transactions.pending.poolUnavailable': 'Transaction pool unavailable',
  'transactions.pending.poolUnsupportedNote':
    'Exposing the pool is a node operator decision — the endpoint this explorer uses keeps its txpool private. Nothing is wrong with the chain; the pending list simply cannot be served from here.',
  'transactions.pending.fetchFailed': 'Failed to fetch the transaction pool',
  'transactions.pending.mempoolNote':
    'Pool entries carry no timestamps, so no age column is shown. This list is this node’s own view of its mempool — other nodes may hold different entries, and being listed does not guarantee inclusion in a block.',
  'transactions.pending.counts': '{pending} pending · {queued} queued',
  'transactions.pending.truncated': 'Showing first {shown} of {total} pending transactions',
  'transactions.pending.flatList': 'Flat list',
  'transactions.pending.groupConflicts': 'Group conflicts',
  'transactions.pending.empty': 'No pending transactions — this node’s pool is empty right now',
  'transactions.pending.groupHeader':
    '{from} · nonce {nonce} · {size} competing transactions — likely winner first',
  'transactions.pending.replaceable': 'Replaceable',
  'transactions.pending.contractCreation': 'Contract creation',
  'transactions.pending.conflictTitle':
    '{size} transactions compete for this sender and nonce — {winner} currently the likely winner',
  'transactions.pending.analysis.empty': 'Pool snapshot empty',
  'transactions.pending.analysis.summary':
    '{pending} pending · {accounts} {accountUnit} · {conflicts} {conflictUnit} · {caps} · {tips}',
  'transactions.pending.analysis.unit.account.one': 'account',
  'transactions.pending.analysis.unit.account.other': 'accounts',
  'transactions.pending.analysis.unit.conflict.one': 'replaceable conflict',
  'transactions.pending.analysis.unit.conflict.other': 'replaceable conflicts',
  'transactions.pending.analysis.caps':
    'fee caps min {min} · p25 {p25} · median {median} · max {max} gwei',
  'transactions.pending.analysis.capsMissing': 'fee caps — no fee data reported',
  'transactions.pending.analysis.tips': 'tips (1559 only) p25 {p25} · median {median} gwei',
  'transactions.pending.analysis.tipsMissing': 'tips (1559 only) — no EIP-1559 entries',
  'transactions.pending.derivation':
    'Derived from this node’s current pool snapshot — other nodes may hold a different view.',
  'transactions.pending.derivationTruncated':
    'Derived from this node’s current pool snapshot (first {shown} of {total} entries shown) — other nodes may hold a different view.',

  // Transaction detail shell.
  'transactions.detail.title': 'Transaction Details',
  'transactions.detail.invalidHash': 'Invalid transaction hash or chain ID',
  'transactions.detail.loading': 'Loading transaction information...',
  'transactions.detail.fetchFailed': 'Failed to fetch transaction information',
  'transactions.detail.value.contractCreation': 'Contract Creation',
  'transactions.detail.txType.legacy': 'Legacy',
  'transactions.detail.txType.eip2930': 'EIP-2930',
  'transactions.detail.txType.eip1559': 'EIP-1559',
  'transactions.detail.txType.eip4844': 'EIP-4844 (Blob)',
  'transactions.detail.txType.eip7702': 'EIP-7702',
  'transactions.detail.txType.unknown': 'Type {type}',
  'transactions.detail.blobCount.one': '{count} blob',
  'transactions.detail.blobCount.other': '{count} blobs',
  'transactions.detail.blobsNotReturned': 'Not returned by this RPC',
  'transactions.detail.blobscanLink': 'View blobs on Blobscan',
  'transactions.detail.blobscanNote':
    'External site, not part of this explorer — blob payloads are not served by this RPC.',
  'transactions.detail.logsTitle': 'Event Logs',
  'transactions.detail.rawTransaction': 'Transaction',
  'transactions.detail.rawReceipt': 'Receipt',
  'transactions.detail.receiptPending': 'No receipt yet — the transaction is still pending',

  // Call trace card.
  'transactions.trace.title': 'Call Trace',
  'transactions.trace.meta': '{calls} calls · depth {depth}',
  'transactions.trace.fetching': 'Fetching call trace…',
  'transactions.trace.unsupported':
    'Call trace not supported by this RPC — the endpoint does not implement debug_traceTransaction. Everything else on this page is unaffected.',
  'transactions.trace.empty': 'No calls recorded.',
  'transactions.trace.fetchFailed': 'Failed to fetch the call trace from this RPC.',
  'transactions.trace.mode.decoded': 'Decoded',
  'transactions.trace.mode.raw': 'Raw',
  'transactions.trace.abiPending': 'Resolving contract ABIs…',
  'transactions.trace.abiTimeout':
    'ABI lookup stopped after {seconds}s — {count} address(es) show selectors only.',
  'transactions.trace.targetNotReported': 'target not reported',
  'transactions.trace.nestedRef': '→ call #{index}',
  'transactions.trace.returns': '→ returns',
  'transactions.trace.abi.custom': 'custom ABI',
  'transactions.trace.abi.implementation': 'implementation {address}',
} as const;

export type TransactionsMessages = typeof transactions;
