// Broadcast domain: the raw-transaction broadcast page (local decode preview,
// mismatch/legacy/sender warnings, RPC rejection classification).
// English stays byte-identical to the pre-i18n rendering.

export const broadcast = {
  'broadcast.title': 'Broadcast Transaction',
  'broadcast.decoderFailed': 'The local decoder failed unexpectedly.',

  'broadcast.disabled.busy': 'Broadcasting…',
  'broadcast.disabled.rechecking': 'Re-checking the pasted transaction…',
  'broadcast.disabled.empty': 'Paste a signed raw transaction first',
  'broadcast.disabled.invalid': 'The pasted input does not decode as a signed transaction',
  'broadcast.disabled.mismatch':
    'Disabled: the transaction is signed for {txChain} (chain ID {txChainId}), not {chain} (chain ID {chainId})',

  'broadcast.raw.title': 'Signed raw transaction',
  'broadcast.raw.description':
    'Broadcasting sends the bytes below through the RPC endpoint this explorer uses for {chain} — the explorer itself stores nothing about it. The decoded preview is computed locally in your browser, so the RPC cannot forge what you see.',
  'broadcast.raw.aria': 'Raw signed transaction',

  'broadcast.button.broadcast': 'Broadcast Transaction',
  'broadcast.button.broadcasting': 'Broadcasting…',
  'broadcast.button.clearFailure': 'Clear failure',

  'broadcast.decodeError':
    'Could not decode the pasted input as a signed transaction — nothing was sent. {error}',
  'broadcast.failure.lead':
    'The transaction was not accepted. The text below is the RPC endpoint\'s own message, shown verbatim — this explorer added nothing to it.',
  'broadcast.reject.known':
    'Known to this RPC node already — it may have been broadcast before: {message}',
  'broadcast.reject.rejected': 'Rejected by the RPC node: {message}',

  'broadcast.preview.title': 'Decoded locally — not yet seen by the RPC',
  'broadcast.preview.description':
    'Everything below was derived in your browser from the pasted bytes alone. Nothing has been sent anywhere until you press Broadcast.',

  'broadcast.warning.wrongNetworkLead': 'Wrong network.',
  'broadcast.warning.wrongNetwork':
    '{strong} This transaction is signed for {txChain} (chain ID {txChainId}), but you are viewing {chain} (chain ID {chainId}). Broadcasting it here cannot reach the signing chain — the button is disabled for that reason.',
  'broadcast.warning.legacyLead': 'Legacy pre-EIP-155 transaction.',
  'broadcast.warning.legacy':
    '{strong} It carries no chain ID, so it is in principle replayable on any chain that still accepts pre-EIP-155 transactions. Broadcasting stays enabled — that judgement is yours, not the explorer\'s.',
  'broadcast.warning.senderLead': 'Sender could not be recovered.',
  'broadcast.warning.sender':
    '{strong} The signature did not yield a sender address, so this preview cannot attribute the transaction to anyone — treat it with care.',

  'broadcast.field.type': 'Type',
  'broadcast.field.chainId': 'Chain ID',
  'broadcast.field.from': 'From',
  'broadcast.field.to': 'To',
  'broadcast.field.value': 'Value',
  'broadcast.field.nonce': 'Nonce',
  'broadcast.field.gasLimit': 'Gas Limit',
  'broadcast.field.gasPrice': 'Gas Price',
  'broadcast.field.maxFeePerGas': 'Max Fee Per Gas',
  'broadcast.field.maxPriorityFeePerGas': 'Max Priority Fee Per Gas',
  'broadcast.field.maxFeePerBlobGas': 'Max Fee Per Blob Gas',
  'broadcast.field.accessList': 'Access List',
  'broadcast.field.blobVersionedHashes': 'Blob Versioned Hashes',
  'broadcast.field.authorizations': 'Authorizations',
  'broadcast.field.inputData': 'Input Data',

  'broadcast.chainId.noneTitle': 'Pre-EIP-155 legacy transactions carry no chain ID',
  'broadcast.chainId.none': 'None (pre-EIP-155)',
  'broadcast.from.notRecoverableTitle':
    'No recoverable signature — the sender cannot be attributed',
  'broadcast.from.notRecoverable': 'Not recoverable',
  'broadcast.to.contractCreationTitle': 'No recipient — this transaction creates a contract',
  'broadcast.to.contractCreation': 'Contract creation',
  'broadcast.value.pre155Title':
    'Denominated in {symbol} of the viewed chain — a pre-EIP-155 transaction names no chain',
  'broadcast.value.weiTitle': '{wei} wei',

  'broadcast.accessList.count.one': '{num} entry',
  'broadcast.accessList.count.other': '{num} entries',
  'broadcast.blobs.count.one': '{num} blob',
  'broadcast.blobs.count.other': '{num} blobs',

  'broadcast.authorizations.title': 'EIP-7702 authorization list entries',
  'broadcast.input.emptyTitle': 'The transaction carries no input data',
  'broadcast.input.empty': 'Empty (0 bytes)',
  'broadcast.input.bytesTitle': '{bytes} bytes',
  'broadcast.input.bytes': '{count} bytes · {preview}',
} as const;

export type BroadcastMessages = typeof broadcast;
