// Address scan domain: the deep-scan panel and the external index-source control
// on the address page.

export const addressScan = {
  'addressScan.title': 'Deep scan',
  'addressScan.intro':
    'A deep scan walks the chain from a start block verifying balance checkpoints — it upgrades this address\'s coverage from discovered to complete for genesis-anchored walks.',
  'addressScan.checking': 'Checking for a deep-scan job…',
  'addressScan.statusUnavailable': 'Deep-scan status is unavailable right now — {message}',

  'addressScan.startBlockLabel': 'Deep scan start block',
  'addressScan.startBlockPlaceholder': 'Start block (default: 0 — earliest)',
  'addressScan.start': 'Start deep scan',
  'addressScan.includeTraces':
    'Record internal transactions (slower — traces each block the walk stops on)',
  'addressScan.startBlockInvalid': 'Start block must be a non-negative integer.',
  'addressScan.conflictNote':
    'Restarting replaces the job\'s bounds and resets all progress and findings for this address.',
  'addressScan.forceRestart': 'Restart deep scan (reset progress)',

  'addressScan.hint.nonGenesis':
    'Non-genesis starts can never claim complete coverage — activity before the start block stays unverifiable.',
  'addressScan.hint.traces':
    'Record internal transactions captures internal calls only in blocks where this address changed — internal calls inside unrelated transactions in non-scanned blocks are not recorded.',
  'addressScan.hint.archiveRpc':
    'Needs an archive-capable RPC: public non-archive nodes reject the historical balance reads the walk depends on.',
  'addressScan.hint.backendLifetime':
    'The walk runs only while the explorer backend runs; it pauses across restarts and resumes.',

  'addressScan.status.pending': 'Pending — the backend has the job; the walk starts shortly',
  'addressScan.status.running': 'Running — walking forward, verifying balance checkpoints',
  'addressScan.status.paused': 'Paused — progress is kept on the server; resume to continue',
  'addressScan.status.error': 'Errored — the walk stopped; see the message below',
  'addressScan.status.complete': 'Complete — the walk reached its end bound',

  'addressScan.progress':
    'Walked {walked} / {total} blocks ({percent}%) — cursor at block {cursor}',
  'addressScan.txsFound': 'Transactions found: {count}',
  'addressScan.tracesRecorded': 'Internal transactions recorded: {count}',
  'addressScan.tracesUnavailable':
    'traces unavailable on this RPC — the walk continued without them',
  'addressScan.etaUnknown': 'Remaining time: no honest estimate yet (needs a measured walking rate)',
  'addressScan.eta': '~{duration} remaining (est. — {rate} blocks/s sampled)',

  'addressScan.pause': 'Pause',
  'addressScan.resume': 'Resume',
  'addressScan.catchup': 'Catch up to latest',
  'addressScan.delete': 'Delete job',
  'addressScan.deleteTitle':
    'Deletes the scan job and its persisted findings (the merged transaction list loses them).',
  'addressScan.catchingUp': 'Catching up…',
  'addressScan.alreadyAtChainHead': 'Already at the chain head',

  'addressScan.completeLine':
    'Deep scan complete — every block from genesis (0) to {toBlock} was walked and verified. No external transaction for this address exists outside this list: this is the product\'s only provable "complete" coverage … up to block {toBlock}.',
  'addressScan.finishedPartial':
    'Walk finished (blocks {fromBlock}–{toBlock}), but coverage stays discovered — a non-genesis start cannot prove there was no activity before block {fromBlock}.',

  'addressScan.startFailed': 'Starting the deep scan failed.',
  'addressScan.catchupFailed': 'Catching up the deep scan failed.',
  'addressScan.pauseFailed': 'Pausing the deep scan failed.',
  'addressScan.resumeFailed': 'Resuming the deep scan failed.',
  'addressScan.deleteFailed': 'Deleting the deep scan failed.',

  'addressScan.source.checking': 'Checking index source…',
  'addressScan.source.settingsUnavailable': 'Index source settings unavailable',
  'addressScan.source.historyHeuristic': 'History source: RPC heuristic scan',
  'addressScan.source.configuredByEnv': 'Index source: {host} (set by INDEXER_TX_APIS on the server)',
  'addressScan.source.configuredExternal': 'Index source: {host} (external indexer)',
  'addressScan.source.remove': 'Remove',
  'addressScan.source.change': 'Change',
  'addressScan.source.add': 'Add index source',
  'addressScan.source.testing': 'Testing endpoint…',
  'addressScan.source.removing': 'Removing…',
  'addressScan.source.noSuggestions':
    'No built-in suggestions for this chain — enter an Etherscan-compatible endpoint URL below.',
  'addressScan.source.catalogConsent':
    'Addresses on this chain will be sent to {host} when an address page loads history.',
  'addressScan.source.enable': 'Enable',
  'addressScan.source.urlLabel': 'Custom Etherscan-compatible endpoint URL',
  'addressScan.source.customConsent':
    'Addresses on this chain will be sent to that host when an address page loads history.',
  'addressScan.source.testAndEnable': 'Test & enable',
  'addressScan.source.unknownError': 'unknown error',
} as const;

export type AddressScanMessages = typeof addressScan;
