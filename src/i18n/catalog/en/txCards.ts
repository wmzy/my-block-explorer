// W2 transaction detail cards (state diff, balance changes, opcode trace, token transfers,
// authorizations, Safe multisig, revert reason, not-found). English is the pre-i18n rendering
// verbatim so existing assertions keep pinning the same copy. Protocol and method identifiers
// (debug_traceTransaction, ERC-20, pc, gas, wei) stay as they are in both locales.

export const txCards = {
  // Unit titles and suffixes shared by several cards.
  'txCards.unit.weiTitle': '{value} wei',
  'txCards.unit.baseUnitsTitle': '{value} base units',
  'txCards.unit.rawUnits': '{amount} (raw units)',

  // Labels shared across cards.
  'txCards.label.sender': 'Sender',
  'txCards.label.nonce': 'Nonce',
  'txCards.label.paymaster': 'Paymaster',
  'txCards.label.status': 'Status',
  'txCards.label.actualGasCost': 'Actual Gas Cost',
  'txCards.label.actualGasUsed': 'Actual Gas Used',
  'txCards.label.authority': 'Authority',
  'txCards.label.delegatesTo': 'Delegates To',
  'txCards.label.chainId': 'Chain ID',
  'txCards.label.method': 'Method',
  'txCards.label.function': 'Function',
  'txCards.label.innerCallTarget': 'Inner Call Target',
  'txCards.label.innerValue': 'Inner Value',
  'txCards.label.operation': 'Operation',
  'txCards.label.innerMethod': 'Inner Method',
  'txCards.label.signatures': 'Signatures',

  // Table column headers (balance changes, gas by opcode, hot PCs).
  'txCards.col.address': 'Address',
  'txCards.col.asset': 'Asset',
  'txCards.col.change': 'Change',
  'txCards.col.beforeAfter': 'Before → After',
  'txCards.col.usd': 'USD',
  'txCards.col.opcode': 'Opcode',
  'txCards.col.count': 'Count',
  'txCards.col.gas': 'Gas',
  'txCards.col.share': 'Share',
  'txCards.col.frame': 'Frame',
  'txCards.col.pc': 'PC',

  // Account Abstraction (ERC-4337).
  'txCards.aa.title': 'Account Abstraction (ERC-4337)',
  'txCards.aa.meta': '{count} {unit} · EntryPoint {version}',
  'txCards.aa.opUnit.one': 'UserOperation',
  'txCards.aa.opUnit.other': 'UserOperations',
  'txCards.aa.calldataNotDecodable': 'calldata not decodable — fields below from UserOperationEvent',
  'txCards.aa.noPaymasterTitle': 'No paymaster — the account paid its own gas',
  'txCards.aa.noEventTitle': 'No UserOperationEvent matched this operation',
  'txCards.aa.success': '✓ Success',
  'txCards.aa.failed': '✗ Failed',

  // EIP-7702 authorizations.
  'txCards.auth.title': 'EIP-7702 Authorizations',
  'txCards.auth.notReported': 'Not reported by node',
  'txCards.auth.notReportedTitle': 'This node did not report the signing EOA',

  // Confirmations.
  'txCards.confirmations.aboveHeadTitle':
    'Transaction block is above the current chain head (likely reorged out)',

  // Event log entries.
  'txCards.log.entry': 'Log #{n}',
  'txCards.log.entryWithIndex': 'Log #{n} (index {index})',

  // Function call.
  'txCards.call.title': 'Function Call',
  'txCards.call.rawInputTitle': 'Raw Input',

  // Resolved signature name.
  'txCards.sig.moreCandidates': '(+{count} more)',

  // Revert reason.
  'txCards.revert.title': 'Revert Reason (best effort)',
  'txCards.revert.checking': 'Checking revert reason…',
  'txCards.revert.unavailable':
    'Reason unavailable — replaying the call did not return a revert string. Replays of older transactions can fail on nodes without archive state.',
  'txCards.revert.caveat':
    'Replayed against end-of-block state — transactions earlier in the same block may alter the result.',

  // Safe-style multisig.
  'txCards.safe.title': 'Safe-style Multisig (execTransaction)',
  'txCards.safe.noInnerMethod': 'None (native transfer)',
  'txCards.safe.signatureSummary': '≈{count} {unit} ({bytes} bytes)',
  'txCards.safe.unit.signature.one': 'signature',
  'txCards.safe.unit.signature.other': 'signatures',
  'txCards.safe.caveat':
    'Detected from the 0x6a761202 calldata selector and ABI shape — this does not verify the target contract is a Gnosis Safe. The signature count is an estimate: approved-hash and contract signatures are not packed as 65-byte ECDSA entries.',

  // State changes (prestate diff / replay).
  'txCards.stateDiff.title': 'State Changes',
  'txCards.stateDiff.meta': '{accounts} accounts · {slots} storage slots · {source}',
  'txCards.stateDiff.fetching': 'Fetching state changes…',
  'txCards.stateDiff.unsupported':
    'State changes not supported by this RPC — the endpoint implements neither debug_traceTransaction (prestateTracer) nor trace_replayTransaction. Everything else on this page is unaffected.',
  'txCards.stateDiff.empty': 'No state changes reported.',
  'txCards.stateDiff.timeout': 'This RPC did not return state changes within {seconds} seconds.',
  'txCards.stateDiff.fetchFailed': 'Failed to fetch state changes from this RPC.',
  'txCards.stateDiff.caveat':
    'Re-executed by the node from its own state; historical transactions need archive state. Storage rows depend on the node’s tracer — a node with storage capture disabled reports none.',
  'txCards.stateDiff.created': 'created',
  'txCards.stateDiff.deleted': 'deleted',
  'txCards.stateDiff.balance': 'balance',
  'txCards.stateDiff.nonce': 'nonce',
  'txCards.stateDiff.code': 'code',
  'txCards.stateDiff.bytesLabel': '{count} bytes',
  'txCards.stateDiff.codeDeployed': 'deployed · {size}',
  'txCards.stateDiff.codeRemoved': 'removed · was {size}',
  'txCards.stateDiff.codeResized': 'changed · {from} → {to}',
  'txCards.stateDiff.codeChanged': 'changed',
  'txCards.stateDiff.slotLabel': 'slot {slot}',
  'txCards.stateDiff.slotMember': '{label} ({type})',
  'txCards.stateDiff.computedSlot': 'computed slot',
  'txCards.stateDiff.moreSlots': '… {count} more storage slots not shown',

  // Balance changes.
  'txCards.balance.title': 'Balance Changes',
  'txCards.balance.meta': '{addresses} addresses · {changes} changes',
  'txCards.balance.tableLabel': 'Balance changes',
  'txCards.balance.tokenBeforeAfterTitle':
    'Token balances before and after are not read; only the change is.',
  'txCards.balance.fetching': 'Fetching balance changes…',
  'txCards.balance.unsupported':
    'Balance changes unavailable — this RPC does not support state tracing. Token rows are not shown on their own because native changes cannot be read.',
  'txCards.balance.empty': 'No balance changes reported.',
  'txCards.balance.timeout': 'This RPC did not return balance changes within {seconds} seconds.',
  'txCards.balance.fetchFailed': 'Failed to fetch balance changes from this RPC.',
  'txCards.balance.caveat':
    'Only balances this transaction touched. Token rows are net changes from Transfer events; token balances before and after are not read.',

  // Opcode trace card.
  'txCards.opcode.title': 'Opcodes & Gas',
  'txCards.opcode.metaJoin': '{first} · {second}',
  'txCards.opcode.metaSteps': '{count} steps',
  'txCards.opcode.metaFrames': '{count} frames',
  'txCards.opcode.metaFailed': '{count} failed',
  'txCards.opcode.unsupported':
    'Opcode trace not supported by this RPC — the endpoint does not implement debug_traceTransaction with the default struct logger. Everything else on this page is unaffected.',
  'txCards.opcode.empty':
    'No opcode steps reported by this node. A plain value transfer runs no bytecode; Anvil only records opcode steps when started with --steps-tracing.',
  'txCards.opcode.noCallTracer':
    'Call frames could not be aligned with the call tracer — frame labels are inferred from depth and call gas may include forwarded amounts.',
  'txCards.opcode.failedFallback': 'failed',
  'txCards.opcode.noStepsRecorded': 'no steps recorded',
  'txCards.opcode.revertPc': 'revert: pc {pc} · {op}',
  'txCards.opcode.revertPcOnly': 'revert: pc {pc}',
  'txCards.opcode.lastStepPc': 'last step: pc {pc} · {op}',
  'txCards.opcode.lastStepPcOnly': 'last step: pc {pc}',
  'txCards.opcode.step.pc': 'pc {pc}',
  'txCards.opcode.step.gas': 'gas {gas}',
  'txCards.opcode.step.depth': 'depth {depth}',
  'txCards.opcode.partialNote':
    'Showing the first {analyzed} of {total} steps; aggregates cover the analyzed prefix only.',
  'txCards.opcode.failedFramesTitle': 'Failed frames',
  'txCards.opcode.gasByOpcodeTitle': 'Gas by opcode',
  'txCards.opcode.moreOpcodes': 'Showing top {shown} of {total} opcodes by gas.',
  'txCards.opcode.hotPcsTitle': 'Hot PCs',
  'txCards.opcode.caveat':
    'Gas is each opcode\'s own charge reported by the node\'s struct logger; gas forwarded by call opcodes is excluded so it is not counted twice. Intrinsic transaction gas and gas refunds are not part of this table.',
  'txCards.opcode.fetching': 'Fetching opcode trace…',
  'txCards.opcode.timeout': 'This RPC did not return an opcode trace within {seconds} seconds.',
  'txCards.opcode.fetchFailed': 'Failed to fetch the opcode trace from this RPC.',
  'txCards.opcode.showMore': 'Show more',

  // Opcode frame inspector.
  'txCards.opcode.frame.inspectTitle': 'Inspect frame',
  'txCards.opcode.frame.frameToInspectLabel': 'Frame to inspect',
  'txCards.opcode.frame.option': '{label} · {count} steps',
  'txCards.opcode.frame.noTarget':
    'No target address: call frames could not be aligned with the call tracer, so bytecode cannot be located.',
  'txCards.opcode.frame.noInitCode':
    'No init code: the call tracer reported this creation frame without its input, so bytecode cannot be located.',
  'txCards.opcode.frame.loadDisassembly': 'Load disassembly',
  'txCards.opcode.frame.readingCode': 'Reading code…',
  'txCards.opcode.frame.codeSummary': '{bytes} bytes · {instructions} instructions · {origin}',
  'txCards.opcode.frame.origin.initCode': 'init code from the call trace',
  'txCards.opcode.frame.origin.priorBlockUnknown': 'code read at the block before this transaction',
  'txCards.opcode.frame.origin.priorBlock':
    'code read at block {block} (the block before this transaction)',
  'txCards.opcode.frame.origin.block': 'code read at the end of block {block}',
  'txCards.opcode.frame.origin.latest': 'current code at the latest block',
  'txCards.opcode.frame.latestCodeCaveat':
    'This node could not serve state at the transaction\'s block; showing the latest code, which may differ from the bytecode that executed.',
  'txCards.opcode.frame.noCode':
    'No bytecode at {address}: the account has no code at this block (precompile, destroyed, or created later).',
  'txCards.opcode.frame.codeFailed': 'Failed to read the frame\'s code from this RPC.',
  'txCards.opcode.frame.loadStack': 'Load stack',
  'txCards.opcode.frame.fetchingStack': 'Fetching stack trace…',
  'txCards.opcode.frame.stackLoaded': 'Stack loaded',
  'txCards.opcode.frame.stackUnsupported':
    'Stack trace not supported by this RPC — debug_traceTransaction with stack snapshots is unavailable.',
  'txCards.opcode.frame.stackTimeout':
    'This RPC did not return a stack trace within {seconds} seconds.',
  'txCards.opcode.frame.stackFailed': 'Failed to fetch the stack trace from this RPC.',
  'txCards.opcode.frame.sourceMapLoading': 'Loading source map…',
  'txCards.opcode.frame.sourceMapFailed': 'Failed to load the source map from the explorer API.',
  'txCards.opcode.frame.sourceMapOffline':
    'Source map needs the explorer API — the backend is not connected.',
  'txCards.opcode.frame.sourceMapTimeout':
    'The explorer API did not return a source map within {seconds} seconds.',
  'txCards.opcode.frame.sourceMapUnavailable':
    'No source map is available for this contract — source locations come from Sourcify-verified or locally compiled contracts.',
  'txCards.opcode.frame.sourceMapNoTarget':
    'No source map: this creation frame has no created-contract address.',
  'txCards.opcode.frame.sourceMapUnmapped':
    'Source map loaded, but none of these instructions map to a source line.',
  'txCards.opcode.frame.sourceMapLatestCaveat':
    'Source map comes from the stored contract source; code was read at the latest block, so lines may not match.',
  'txCards.opcode.frame.viewGroupLabel': 'Inspector view',
  'txCards.opcode.frame.viewExecuted': 'Executed path',
  'txCards.opcode.frame.viewDisassembly': 'Disassembly',
  'txCards.opcode.frame.stepsUnavailable':
    'Step list is not kept for traces over {max} steps; load the stack to inspect the analyzed prefix.',
  'txCards.opcode.frame.emptyStack': 'empty stack',
  'txCards.opcode.frame.stackTruncated':
    'Stack segment capped at {cap} steps; showing the first {cap} of {total}.',
  'txCards.opcode.frame.showingSteps': 'Showing {shown} of {total} steps',
  'txCards.opcode.frame.executedOnly': 'Executed only',
  'txCards.opcode.frame.disassemblyEmpty':
    'No executed instructions in this frame at the analyzed step range.',
  'txCards.opcode.frame.showingInstructions': 'Showing {shown} of {total} instructions',
  'txCards.opcode.frame.truncatedTitle': 'PUSH immediate cut off by the end of the code.',
  'txCards.opcode.frame.undefinedOpcode': 'Undefined opcode.',
  'txCards.opcode.frame.instructionTitleTruncated': '{description} {note}',

  // Token transfers card.
  'txCards.transfers.title': 'Token Transfers',
  'txCards.transfers.tokenId': 'Token ID {id}',
  'txCards.transfers.idAmount': 'ID {id} × {amount}',
  'txCards.transfers.tokenOf': 'Token: {token}',

  // Transaction not found card.
  'txCards.notFound.title': 'Transaction Not Found',
  'txCards.notFound.lead':
    'No transaction with this hash is known to {chain}. This usually means one of three things:',
  'txCards.notFound.pendingLead': 'Still pending.',
  'txCards.notFound.pendingBody':
    '{lead} The transaction was broadcast but not mined yet, or this explorer\'s indexer has not reached its block. Give it a minute, then {retry}.',
  'txCards.notFound.tryAgain': 'try again',
  'txCards.notFound.networkLead': 'Different network.',
  'txCards.notFound.networkBody':
    '{lead} A transaction hash only exists on the chain it was signed for. Use the chain selector above{recheck}, or {link}.',
  'txCards.notFound.recheck': ', re-check this hash on {chains}',
  'txCards.notFound.chainJoin': '{first}, {second}',
  'txCards.notFound.searchLink': 'search across chains',
  'txCards.notFound.reorgedLead': 'Reorged out.',
  'txCards.notFound.reorgedBody':
    '{lead} The transaction was once confirmed but its block was orphaned in a chain reorganization. If you know its block number, open {link} and check whether that block still contains it.',
  'txCards.notFound.blockListLink': 'the block list',
} as const;

export type TxCardsMessages = typeof txCards;
