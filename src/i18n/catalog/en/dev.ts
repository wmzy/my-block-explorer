// Dev domain: the local dev-node console (probe states, node/accounts/snapshots/pool/reset
// cards) plus the pure devForm parser validation messages.
// English stays byte-identical to the pre-i18n rendering.

export const dev = {
  'dev.pageTitle': 'Dev node console',

  'dev.probe.checking': 'Checking whether this chain\'s RPC is a local dev node…',
  'dev.probe.failedTitle': 'Dev node probe failed',
  'dev.probe.failedDescription': 'The RPC endpoint did not answer the probe.',

  'dev.notDev.title': 'Not a local dev node',
  'dev.notDev.description':
    'This chain\'s RPC is not an Anvil or Hardhat node, so there is nothing to control here.',
  'dev.notDev.clientVersion': 'Client version:',
  'dev.notDev.notReported': 'not reported',
  'dev.notDev.howTo':
    'To use this console, point the chain\'s RPC at a local dev node — for example Anvil on {url} — then check again.',
  'dev.notDev.checkAgain': 'Check again',

  'dev.load.failure': '{section}: {error}',
  'dev.load.banner': 'Some node data could not be read — {errors}',
  'dev.section.head': 'head',
  'dev.section.accounts': 'accounts',
  'dev.section.automine': 'automine',
  'dev.section.intervalMining': 'interval mining',

  'dev.action.cancel': 'Cancel',
  'dev.action.refresh': 'Refresh',

  'dev.label.blockCount': 'Block count',
  'dev.label.interval': 'Interval',
  'dev.label.seconds': 'Seconds',
  'dev.label.timestamp': 'Timestamp',
  'dev.label.nonce': 'Nonce',
  'dev.label.code': 'Code',
  'dev.label.slot': 'Slot',
  'dev.label.value': 'Value',
  'dev.label.maxFeePerGas': 'Max fee per gas',
  'dev.label.maxPriorityFeePerGas': 'Max priority fee per gas',

  'dev.field.address': 'Address',

  'dev.form.enterAddress': 'Enter an address',
  'dev.form.notAddress': 'Not an address — expected 0x followed by 40 hex digits',
  'dev.form.badChecksum': 'The letter case is not a valid checksum — use {checksummed}',
  'dev.form.enterHash': 'Enter a transaction hash',
  'dev.form.notHash': 'Not a transaction hash — expected 0x followed by 64 hex digits',
  'dev.form.integerWhole': '{label} must be a whole number',
  'dev.form.integerTooLarge': '{label} is too large',
  'dev.form.integerMin': '{label} must be at least {min}',
  'dev.form.integerMax': '{label} must be at most {max}',
  'dev.form.weiWhole': '{label} must be a whole number of wei',
  'dev.form.enterAmount': 'Enter an amount in {symbol}',
  'dev.form.negative': 'The amount cannot be negative',
  'dev.form.invalidAmount':
    'Invalid amount — enter a decimal number with at most {decimals} decimal places',
  'dev.form.enterHex': 'Enter {label}',
  'dev.form.hexPrefix': '{label} must be hex with a 0x prefix',
  'dev.form.hexEven': '{label} must have an even number of hex digits',
  'dev.form.hexBytes': '{label} must be exactly {bytes} byte ({digits} hex digits)',
  'dev.form.enterStorage': 'Enter a {label}',
  'dev.form.hexMaxWord': '{label} must fit in one 32-byte word (64 hex digits)',
  'dev.form.rpcProtocols': 'The fork URL must use http, https, ws or wss',
  'dev.form.invalidUrl': 'That is not a valid URL',

  'dev.node.title': 'Node',
  'dev.node.description':
    'Mining, clock and automine controls — every action changes the node itself.',
  'dev.node.kind': 'Kind',
  'dev.node.clientVersion': 'Client version',
  'dev.node.headBlock': 'Head block',
  'dev.node.automine': 'Automine',
  'dev.node.intervalMining': 'Interval mining',
  'dev.node.notLoaded': 'not loaded',
  'dev.node.unknown': 'unknown — node does not report it',
  'dev.node.automine.enabled': 'enabled',
  'dev.node.automine.disabled': 'disabled',
  'dev.node.interval.off': 'off',
  'dev.node.interval.every': 'every {ms} ms',
  'dev.node.disableAutomine': 'Disable automine',
  'dev.node.enableAutomine': 'Enable automine',
  'dev.node.section.mining': 'Mining',
  'dev.node.section.time': 'Time',
  'dev.node.blocksToMine': 'Blocks to mine',
  'dev.node.mine': 'Mine',
  'dev.node.intervalMs': 'Interval (ms)',
  'dev.node.intervalHint': '0 stops interval mining; Anvil rounds up to whole seconds',
  'dev.node.setInterval': 'Set interval',
  'dev.node.stopInterval': 'Stop interval',
  'dev.node.secondsToAdd': 'Seconds to add',
  'dev.node.increaseTime': 'Increase time',
  'dev.node.nextTimestampLabel': 'Next block timestamp (unix seconds)',
  'dev.node.setTimestamp': 'Set timestamp',
  'dev.node.result.automineEnabled': 'Automine enabled on the node',
  'dev.node.result.automineDisabled': 'Automine disabled on the node',
  'dev.node.result.mined.one': 'Mined {count} block',
  'dev.node.result.mined.other': 'Mined {count} blocks',
  'dev.node.result.intervalOff': 'Interval mining set to 0 ms (off)',
  'dev.node.result.intervalSet': 'Interval mining set to every {ms} ms',
  'dev.node.result.intervalStopped': 'Interval mining turned off',
  'dev.node.result.timeMoved':
    'Time moved forward by {seconds} s — the node returned {returned}',
  'dev.node.result.timestampSet': 'Next block timestamp set to {value} (unix seconds)',

  'dev.accounts.title': 'Accounts',
  'dev.accounts.description':
    'Unlocked node accounts plus the addresses impersonated in this browser.',
  'dev.accounts.loading': 'Loading accounts…',
  'dev.accounts.empty': 'The node reports no unlocked accounts.',
  'dev.row.nonce': 'nonce {nonce}',
  'dev.accounts.noCode': 'no code',
  'dev.accounts.codeSize': 'code {bytes} bytes',
  'dev.accounts.impersonated': 'impersonated',
  'dev.accounts.stop': 'Stop',
  'dev.accounts.section.impersonate': 'Impersonate',
  'dev.accounts.section.setBalance': 'Set balance',
  'dev.accounts.section.setNonce': 'Set nonce',
  'dev.accounts.section.setCode': 'Set code',
  'dev.accounts.section.setStorage': 'Set storage',
  'dev.accounts.impersonateButton': 'Impersonate',
  'dev.accounts.amountLabel': 'Amount ({symbol})',
  'dev.accounts.amountHint': 'Native units, e.g. 1.5',
  'dev.accounts.setBalanceButton': 'Set balance',
  'dev.accounts.setNonceButton': 'Set nonce',
  'dev.accounts.codeLabel': 'Code (hex, 0x to clear)',
  'dev.accounts.setCodeButton': 'Set code',
  'dev.accounts.slotLabel': 'Slot (hex word, padded to 32 bytes)',
  'dev.accounts.valueFieldLabel': 'Value (hex word, padded to 32 bytes)',
  'dev.accounts.setStorageButton': 'Set storage',
  'dev.accounts.result.stoppedImpersonating': 'Stopped impersonating {address}',
  'dev.accounts.result.nowImpersonating': 'Now impersonating {address}',
  'dev.accounts.result.balanceSet': 'Balance of {address} set to {wei} wei ({native})',
  'dev.accounts.result.nonceSet': 'Nonce of {address} set to {nonce}',
  'dev.accounts.result.codeCleared': 'Code at {address} cleared',
  'dev.accounts.result.codeSet': 'Code at {address} set to {code}',
  'dev.accounts.result.storageSet': 'Storage slot {slot} at {address} set to {value}',

  'dev.pool.title': 'Pending pool',
  'dev.pool.description':
    'Transactions waiting on the node. Hardhat does not list its pool — drop by hash still works there.',
  'dev.pool.refresh': 'Refresh pool',
  'dev.pool.loadError': 'The pending pool could not be read — {error}',
  'dev.pool.notLoaded': 'Pool not loaded yet.',
  'dev.pool.unsupported':
    'This node does not list its pending pool. Drop a transaction by hash below.',
  'dev.pool.unsupportedWithReason':
    'This node does not list its pending pool — {reason}. Drop a transaction by hash below.',
  'dev.pool.empty': 'The pool reports no pending transactions.',
  'dev.pool.contractCreation': 'contract creation',
  'dev.pool.dropButton': 'Drop',
  'dev.pool.replaceButton': 'Replace',
  'dev.pool.replaceNotOffered': 'contract creation — replace not offered',
  'dev.pool.legacyNote':
    'Legacy-priced transaction (gas price {gasPrice} wei) — the replacement is sent as EIP-1559 with the fees below.',
  'dev.pool.nonceFixed': 'Nonce (fixed)',
  'dev.pool.maxFeeLabel': 'Max fee per gas (wei)',
  'dev.pool.maxPriorityLabel': 'Max priority fee per gas (wei)',
  'dev.pool.sendReplacement': 'Send replacement',
  'dev.pool.dropByHashSection': 'Drop by hash',
  'dev.pool.hashLabel': 'Transaction hash',
  'dev.pool.dropByHashButton': 'Drop by hash',
  'dev.pool.drop.title': 'Drop pending transaction',
  'dev.pool.drop.body':
    'Remove {short} from the node\'s pool? The sender can rebroadcast it — nothing is cancelled on chain.',
  'dev.pool.drop.bodyWithNonce':
    'Remove {short} (nonce {nonce}) from the node\'s pool? The sender can rebroadcast it — nothing is cancelled on chain.',
  'dev.pool.drop.confirm': 'Drop transaction',
  'dev.pool.result.dropped': 'Dropped {short} from the pool',
  'dev.pool.error.noFeeBump':
    'Enter at least one bumped fee — a replacement has to be priced differently',
  'dev.pool.result.replaced':
    'Replacement for {short} sent — {txHash} (nonce {nonce})',

  'dev.snapshots.title': 'Snapshots',
  'dev.snapshots.description':
    'Snapshot ids are kept in THIS BROWSER only — the node does not return a snapshot list, so another browser cannot see or revert them.',
  'dev.snapshots.label': 'Snapshot label (optional)',
  'dev.snapshots.take': 'Take snapshot',
  'dev.snapshots.recorded': 'Recorded in this browser',
  'dev.snapshots.readError':
    'Snapshot records could not be read from this browser\'s storage — {error}',
  'dev.snapshots.empty': 'No snapshots recorded in this browser for this chain yet.',
  'dev.snapshots.unlabelled': '(unlabelled)',
  'dev.snapshots.revertButton': 'Revert',
  'dev.snapshots.revert.title': 'Revert snapshot',
  'dev.snapshots.revert.body':
    'Revert the node to snapshot “{name}”? Blocks mined and state changed after it was taken are discarded on the node. The snapshot records kept in this browser are not rolled back.',
  'dev.snapshots.revert.confirm': 'Revert snapshot',
  'dev.snapshots.result.taken': 'Snapshot “{label}” taken (id {id})',
  'dev.snapshots.result.reverted': 'Reverted the node to snapshot “{name}”',

  'dev.reset.title': 'Reset node',
  'dev.reset.description':
    'Wipes the node\'s state back to genesis, or to a fresh fork when a URL is given.',
  'dev.reset.forkUrlLabel': 'Fork URL (optional)',
  'dev.reset.confirm': 'Reset node',
  'dev.reset.confirmTitle': 'Reset the dev node',
  'dev.reset.bodyGenesis':
    'This resets the node to genesis: every block, transaction and account change on it is discarded. This explorer also drops its cached contract sources, storage layouts and browse cache for this chain.',
  'dev.reset.bodyFork':
    'This resets the node to a fresh fork of {fork}: every block, transaction and account change on the current node is discarded. This explorer also drops its cached contract sources, storage layouts and browse cache for this chain.',
  'dev.reset.result.genesis': 'Node reset to genesis (head #0)',
  'dev.reset.result.newHead': 'Node reset — new head #{head}',
  'dev.reset.done.genesis': 'Node reset to genesis — head is now #0.',
  'dev.reset.done.newHead': 'Node reset — head is now #{head}.',
  'dev.reset.clearedUnknown': 'This explorer did not report cleared cache counts for the chain.',
  'dev.reset.cleared':
    'Cleared from this explorer: {contractSources} contract source(s), {storageLayouts} storage layout(s), {blocks} cached block(s), {transactions} cached transaction(s).',
  'dev.reset.clearWarning':
    'The node was reset, but clearing this explorer\'s cached data for the chain failed: {error}',
} as const;

export type DevMessages = typeof dev;
