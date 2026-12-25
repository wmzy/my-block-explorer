// Contract interact domain: interaction surface, function call forms, custom ABI
// editor, ABI list panel, read-all getters, state-override input and revoke intents.
// English stays byte-identical to the pre-i18n rendering.

export const contractInteract = {
  'contractInteract.title': 'Contract Interaction',
  'contractInteract.title.readProxy': 'Read as Proxy',
  'contractInteract.title.readProxyWithImpl': 'Read as Proxy ({impl})',
  'contractInteract.title.writeProxy': 'Write as Proxy',
  'contractInteract.title.writeProxyWithImpl': 'Write as Proxy ({impl})',
  'contractInteract.loading': 'Loading contract functions...',
  'contractInteract.unknownError': 'Unknown error',
  'contractInteract.abiUnavailable': 'Contract ABI not available',
  'contractInteract.blocks.invalid': 'Enter a block number',
  'contractInteract.noMatch': 'No functions match the current filters',
  'contractInteract.devAccountsError':
    'The dev node\'s accounts could not be loaded, so “Send via node” is hidden: {error}',

  // Inferred ABI (unverified contract) flow
  'contractInteract.inferred.loading':
    'No verified ABI — reading the contract bytecode to guess its functions…',
  'contractInteract.inferred.guessing': 'Guessing ABI from bytecode…',
  'contractInteract.inferred.noFunctions': 'no functions were found in the bytecode',
  'contractInteract.inferred.emptyAbi': 'the inferred ABI is empty',
  'contractInteract.inferred.failedWithHint':
    'Could not guess functions from bytecode: {reason}. Paste an ABI above to unlock the full Interact surface.',
  'contractInteract.inferred.failed': 'Could not guess functions from bytecode: {reason}.',
  'contractInteract.inferred.revokeOnly':
    'Contract ABI not available — only the revoke action above is offered here. Paste an ABI below the tab bar to unlock the full Interact surface.',

  // Proxy / diamond banners
  'contractInteract.proxy.own': 'Interacting with the proxy contract itself (admin functions).',
  'contractInteract.proxy.diamond':
    'Interacting via the diamond proxy address — the function list merges every facet’s ABI.',
  'contractInteract.proxy.impl': 'Interacting with implementation contract via proxy address.',
  'contractInteract.proxy.implementationLabel': 'Implementation: {address}',
  'contractInteract.facets.unavailable':
    'ABI unavailable for {list} — those facets\' functions are not offered.',
  'contractInteract.facets.skipped':
    'Shared function signatures kept from the first facet: {list}.',

  // Guessed ABI banner + risk scan
  'contractInteract.guessed.lead': 'ABI guessed from bytecode',
  'contractInteract.guessed.banner':
    '{strong} — this contract is not verified. Function selectors, argument types and state mutability were inferred from its bytecode (evmole) and public signature lookups; names and types can be wrong, and return values are shown as raw hex.',
  'contractInteract.guessed.resolved':
    'Names resolved for {resolved} of {total} selectors via signature lookup. Paste an ABI above for the exact interface.',
  'contractInteract.guessed.riskNone':
    'Risk scan of the guessed ABI: no mint, pause, blacklist, upgrade, ownership or fee-control function names found — static name scan only, not an audit; resolved names are required for a match.',
  'contractInteract.guessed.riskHeading':
    'Risk scan of the guessed ABI (static name scan — not an audit):',
  'contractInteract.guessed.writeRisk':
    'Write functions are guessed as state-changing. Sending a transaction built from a guessed ABI is risky: the inferred signature, argument types or mutability may be wrong.',

  // Filters and wallet intro
  'contractInteract.filter.type': 'Type:',
  'contractInteract.filter.all': 'All',
  'contractInteract.filter.read': 'Read',
  'contractInteract.filter.write': 'Write',
  'contractInteract.filter.name': 'Name:',
  'contractInteract.filter.namePlaceholder': 'Filter by name...',
  'contractInteract.filter.block': 'Block:',
  'contractInteract.filter.blockPlaceholder': 'Latest',
  'contractInteract.filter.blockAria': 'Block number override',
  'contractInteract.filter.reset': 'Reset',
  'contractInteract.wallet.introNoWallet':
    'Write functions are simulations only. To execute transactions, use a Web3 wallet.',
  'contractInteract.wallet.introWithWallet':
    'Write functions simulate locally — or send them from your wallet below. This explorer never sees your keys.',
  'contractInteract.wallet.rejectedStayed': 'Rejected in wallet — wallet stayed on {chain}.',
  'contractInteract.wallet.unknownChain':
    'Unknown chain to this wallet — add chainId {chainId} in the wallet and retry.',
  'contractInteract.wallet.switched': 'Wallet switched to {chain}.',
  'contractInteract.wallet.noAccounts': 'No accounts available in wallet',

  // Revoke approval area
  'contractInteract.revoke.title': 'Revoke approval',
  'contractInteract.revoke.unavailableBody':
    'This revoke link does not describe a revocable approval, so nothing was pre-filled. Re-scan the address page\'s Approvals card and use its Revoke action, or manage approvals on revoke.cash.',
  'contractInteract.revoke.heading': 'Revoke {kind} approval',
  'contractInteract.revoke.standardAbiNote':
    'Using the standard {kind} ABI — not this contract\'s verified ABI. A non-standard token could behave differently; verify before sending.',
  'contractInteract.revoke.verifiedAbiNote':
    'Function taken from this contract\'s verified ABI.',
  'contractInteract.revoke.summaryErc20':
    'approve({spender}, 0) sets this spender\'s allowance to zero — the standard ERC-20 revoke.',
  'contractInteract.revoke.summaryErc721':
    'approve({zeroAddress}, {tokenId}) clears the approval for token #{tokenId} only — other tokens and operator approvals keep their state.',
  'contractInteract.revoke.summaryErc1155':
    'setApprovalForAll({spender}, false) revokes this operator\'s access to every token id of this contract.',

  // Read all getters panel
  'contractInteract.readAll.title': 'Read all getters',
  'contractInteract.readAll.hint.one':
    '{count} zero-argument read function — one Multicall3 aggregate3 request; a failing getter does not block the others.',
  'contractInteract.readAll.hint.other':
    '{count} zero-argument read functions — one Multicall3 aggregate3 request; a failing getter does not block the others.',
  'contractInteract.readAll.reading.one': 'Reading {count} getter…',
  'contractInteract.readAll.reading.other': 'Reading {count} getters…',
  'contractInteract.readAll.button': 'Read all getters ({count})',
  'contractInteract.readAll.failed': 'Read all failed: {message}',
  'contractInteract.readAll.modeNoNode': 'Read did not reach the node',
  'contractInteract.readAll.modeMulticall.one': 'Read in {count} Multicall3 request (aggregate3)',
  'contractInteract.readAll.modeMulticall.other':
    'Read in {count} Multicall3 requests (aggregate3)',
  'contractInteract.readAll.modeIndividual.one':
    'Multicall3 unavailable — read individually with {count} RPC call',
  'contractInteract.readAll.modeIndividual.other':
    'Multicall3 unavailable — read individually with {count} RPC calls',
  'contractInteract.readAll.metaBlock': '{mode} at block {block}',
  'contractInteract.readAll.metaFailed': '{mode} at block {block} · {failed} failed',
  'contractInteract.readAll.stale':
    'Results are from block {doneBlock} — click Read all getters to refresh for block {currentBlock}.',

  // Custom ABI editor
  'contractInteract.customAbi.title': 'Use custom ABI',
  'contractInteract.customAbi.active': 'Active',
  'contractInteract.customAbi.unlockImpl':
    'The implementation contract is not verified, so its ABI is not available from verification services. Paste the implementation\'s ABI here to unlock the ABI, Events and Interact views, or switch to the Proxy view to use the proxy\'s own ABI. Pasting an ABI does not verify the contract and is not shared with other users.',
  'contractInteract.customAbi.unlockNoAbi':
    'No ABI is available for this contract from verification services. Paste a contract ABI (a JSON array) to unlock the ABI, Events and Interact views. It is saved in this browser for this chain and address and persists across sessions. Pasting an ABI does not verify the contract and is not shared with other users.',
  'contractInteract.customAbi.jsonAria': 'Custom ABI JSON',
  'contractInteract.customAbi.validate': 'Validate',
  'contractInteract.customAbi.apply': 'Apply',
  'contractInteract.customAbi.clear': 'Clear',
  'contractInteract.customAbi.copy': 'Copy ABI',
  'contractInteract.customAbi.copied': 'Copied!',
  'contractInteract.customAbi.shapeError':
    'ABI must be a JSON array of entries with a string "type" field',
  'contractInteract.customAbi.invalidJson': 'Not valid JSON: {error}',
  'contractInteract.customAbi.valid.one': 'Valid ABI: {count} entry',
  'contractInteract.customAbi.valid.other': 'Valid ABI: {count} entries',
  'contractInteract.customAbi.ignored.one':
    '({count} constructor/fallback/receive entry ignored)',
  'contractInteract.customAbi.ignored.other':
    '({count} constructor/fallback/receive entries ignored)',

  // ABI list panel
  'contractInteract.abiList.category.all': 'All',
  'contractInteract.abiList.category.read': 'Read',
  'contractInteract.abiList.category.write': 'Write',
  'contractInteract.abiList.category.event': 'Events',
  'contractInteract.abiList.category.error': 'Errors',
  'contractInteract.abiList.category.misc': 'Other',
  'contractInteract.abiList.categoryCount': '{category} ({count})',
  'contractInteract.abiList.list': 'List',
  'contractInteract.abiList.rawJson': 'Raw JSON',
  'contractInteract.abiList.filterAria': 'Filter ABI entries by name or type',
  'contractInteract.abiList.filterPlaceholder': 'Filter by name or type…',
  'contractInteract.abiList.selectAll': 'Select all',
  'contractInteract.abiList.clear': 'Clear',
  'contractInteract.abiList.noMatches': 'No matching entries',
  'contractInteract.abiList.copySelected': 'Copy selected ({count})',
  'contractInteract.abiList.includesErrors.one':
    'Always includes {count} error definition so reverts decode',
  'contractInteract.abiList.includesErrors.other':
    'Always includes {count} error definitions so reverts decode',

  // FunctionCallForm
  'contractInteract.form.contractAddressUnavailable': 'contract address unavailable',
  'contractInteract.form.invalidNativeAmount': 'Invalid {symbol} amount',
  'contractInteract.form.noDefaultRpc': 'no default RPC URL known for this chain',
  'contractInteract.form.invalidAddress': 'invalid address',
  'contractInteract.form.optionalPlaceholder': 'optional — leave empty to omit',
  'contractInteract.form.enterType': 'Enter {type}',
  'contractInteract.form.valueLabel': 'Value ({symbol})',
  'contractInteract.form.weiHint': '= {wei} wei',
  'contractInteract.form.fromLabel': 'From Address (optional)',
  'contractInteract.form.stateOverrides': 'State overrides (advanced)',
  'contractInteract.form.overrideMap': 'Override map (JSON)',
  'contractInteract.form.stateOverrideNote':
    'Applies to the simulated eth_call only — never attached to wallet sends, never broadcast, never persisted.',
  'contractInteract.form.guessedWriteWarning':
    'Guessed ABI — this function\'s signature and state mutability were inferred from bytecode. Verify what it does before sending a transaction.',
  'contractInteract.form.query': 'Query',
  'contractInteract.form.simulate': 'Simulate',
  'contractInteract.form.sending': 'Sending...',
  'contractInteract.form.walletSendTitle':
    'Broadcast this call from your wallet (eth_sendTransaction) — the wallet estimates gas and confirms',
  'contractInteract.form.sendWithWallet': 'Send with wallet',
  'contractInteract.form.devAccountAria': 'Dev node account to send from',
  'contractInteract.form.devSendTitle':
    'Send this call from the selected node account — the dev node signs it, no injected wallet needed',
  'contractInteract.form.sendViaNode': 'Send via node',
  'contractInteract.form.castTitle':
    'Copy a runnable foundry cast command — uses the chain\'s default public RPC; replace with your own endpoint if rate-limited',
  'contractInteract.form.calldataTitle': 'Copy the ABI-encoded calldata (0x…) for this call',
  'contractInteract.form.viemTitle':
    'Copy a runnable viem TypeScript snippet for this call — embeds the abi (error entries included) and the chain\'s rpc url',
  'contractInteract.form.copyCast': 'Copy as cast',
  'contractInteract.form.copyCalldata': 'Copy calldata',
  'contractInteract.form.copyViem': 'Copy as viem',
  'contractInteract.form.walletNote':
    'Sent from your wallet; this explorer never sees your keys.',
  'contractInteract.form.devNote':
    'Sent from a node account — unlocked or impersonated accounts are signed by the dev node itself, so no injected wallet is needed.',
  'contractInteract.form.walletRejectedNote': 'Rejected in wallet',
  'contractInteract.form.sentBroadcast': 'Sent — transaction broadcast:',
  'contractInteract.form.walletSendError': 'Wallet send error:',
  'contractInteract.form.sentViaNode': 'Sent via node — transaction broadcast:',
  'contractInteract.form.devSendError': 'Dev node send error:',
  'contractInteract.form.result': 'Result:',
  'contractInteract.form.simulatedTag': 'simulated — not sent',
  'contractInteract.form.guessedRawNote':
    'Guessed ABI has no output types — return data is raw hex.',
  'contractInteract.form.error': 'Error:',
  'contractInteract.form.guessedChip': 'guessed',

  // State override input
  'contractInteract.stateOverride.invalidJson': 'stateOverride: not valid JSON ({reason})',
  'contractInteract.stateOverride.combineConflict':
    '{address}.state: cannot combine state and stateDiff on one address',
  'contractInteract.stateOverride.empty':
    'stateOverride: empty object — no override will be sent',

  // Argument parsing / encoding errors (paramParsing, cast/viem/guessed builders).
  'contractInteract.arg.label': 'arg {index}',
  'contractInteract.arg.required': '{label}: required',
  'contractInteract.arg.withLabel': '{label}: {error}',
  'contractInteract.arg.missingValue': 'missing argument value',
  'contractInteract.arg.invalidArguments': 'invalid arguments',
  'contractInteract.arg.unsupportedArrayType': '{label}: unsupported type \'{type}\'',
  'contractInteract.arg.expectedItems': '{label}: expected {count} items, got {got}',
  'contractInteract.arg.expectedTupleValues':
    '{label}: expected {count} tuple values, got {got}',
  'contractInteract.arg.invalidBool': 'invalid bool — use true or false',
  'contractInteract.arg.invalidHex': 'invalid {type} — expected 0x-prefixed hex',
  'contractInteract.arg.invalidBytesOdd': 'invalid bytes — odd hex length',
  'contractInteract.arg.invalidHexDigits': 'invalid {type} — expected {expected} hex digits',
  'contractInteract.arg.invalidInteger': 'invalid {type} — expected an integer',
  'contractInteract.arg.outOfRange': 'value out of range for {type}',
  'contractInteract.arg.malformedMissingClosing': 'malformed list — missing closing bracket',
  'contractInteract.arg.malformedUnbalanced': 'malformed list — unbalanced brackets or quotes',
  'contractInteract.arg.cannotEncodeCalldata': 'cannot encode calldata: {message}',
  'contractInteract.arg.invalidSelector': 'invalid function selector',

  // State-override structure validation (util/stateOverride).
  'contractInteract.stateOverride.detail.mapShape':
    '{address}.{field}: must be an object mapping 32-byte slot hex to 32-byte value hex',
  'contractInteract.stateOverride.detail.tooManySlots':
    '{address}.{field}: too many slots (max {max})',
  'contractInteract.stateOverride.detail.badSlotKey':
    '{address}.{field}: slot key {preview} is not a 32-byte hex value',
  'contractInteract.stateOverride.detail.badSlotValue':
    '{address}.{field}[{slot}]: value must be a 32-byte hex value',
  'contractInteract.stateOverride.detail.rootShape':
    'stateOverride: must be an object keyed by address',
  'contractInteract.stateOverride.detail.tooManyAddresses':
    'stateOverride: too many addresses (max {max})',
  'contractInteract.stateOverride.detail.badAddress':
    'stateOverride: address key {preview} is not a valid hex address',
  'contractInteract.stateOverride.detail.entryShape': '{address}: must be an object',
  'contractInteract.stateOverride.detail.badQuantity':
    '{address}.{field}: must be a hex quantity like 0x1 (no leading zeros)',
  'contractInteract.stateOverride.detail.badCode':
    '{address}.code: must be even-length hex bytecode of at least one byte',
  'contractInteract.stateOverride.detail.unknownField':
    '{address}.{field}: unknown field (expected balance, nonce, code, state, or stateDiff)',
  'contractInteract.stateOverride.detail.emptyEntry':
    '{address}: at least one override field is required',

  // Read-all getters failure reasons.
  'contractInteract.readAll.reason.errorNoReason': 'Error (no reason)',
  'contractInteract.readAll.reason.revertedNoReason': 'reverted (no reason)',
  'contractInteract.readAll.reason.revertedHex': 'reverted: {hex}',
  'contractInteract.readAll.reason.cannotDecode':
    'cannot decode return data: {message}',
  'contractInteract.readAll.reason.invalidSelector':
    'cannot encode call: invalid selector {selector}',
  'contractInteract.readAll.reason.cannotEncode': 'cannot encode call: {message}',
} as const;

export type ContractInteractMessages = typeof contractInteract;
