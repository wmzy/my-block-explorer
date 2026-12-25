// Ops domain: the operator dashboard (backend, storage, indexing, watch, rate limit,
// deep scans, artifact verification, backup notes, uninstall) plus the metadata packs
// card and labels CSV import/export.
// English stays byte-identical to the pre-i18n rendering.

export const ops = {
  'ops.title': 'Ops Dashboard',
  'ops.chainInfo':
    'Operator overview of this backend — storage, indexing, watch subscriptions, deep scans, build-artifact verification and rate limiting. Not chain-scoped: it reads the main DuckDB and the data/ directory, like the SQL console.',
  'ops.loading': 'Loading the ops summary…',
  'ops.rateCopy': 'the ops summary allows 6 requests per minute.',
  'ops.loadFailed': 'Failed to load the ops summary.',

  'ops.gate.title': 'Ops dashboard is locked — admin token required.',
  'ops.gate.unauthorized':
    'This backend has an ADMIN_TOKEN configured, so the ops summary requires it — and this browser has none (or a wrong one) stored. Open the settings dialog (⚙️ RPC, top right), enter the server’s ADMIN_TOKEN in the Admin token section, and save.',
  'ops.gate.stricter':
    'The ops summary is open in zero-config local sessions, so this 403 did not come from its own gate — something stricter is answering for this backend. Storing the operator’s ADMIN_TOKEN in this browser (⚙️ RPC → Admin token) and retrying is the fastest way forward.',
  'ops.gate.tokenNote':
    'The token is stored in this browser only and is sent as the x-admin-token header on every ops request.',

  'ops.error.adminRequired':
    'The server requires an admin token for this action. Set it in the RPC/settings modal (⚙) and retry.',
  'ops.error.tooManyRequests': 'Too many requests — retry after {seconds}s.',
  'ops.action.cancel': 'Cancel',
  'ops.chainLabel': 'chain {id}',

  'ops.status.none': 'none',
  'ops.status.entry': '{count} {status}',
  'ops.status.indexing': 'indexing',
  'ops.status.paused': 'paused',
  'ops.status.pending': 'pending',
  'ops.status.completed': 'completed',
  'ops.status.error': 'error',
  'ops.status.running': 'running',
  'ops.status.complete': 'complete',

  'ops.backend.title': 'Backend',
  'ops.backend.description':
    'This snapshot came from the backend itself; it auto-refreshes every 30 seconds while this tab is visible.',
  'ops.backend.version': 'Version',
  'ops.backend.uptime': 'Uptime',
  'ops.backend.snapshotTaken': 'Snapshot taken',
  'ops.backend.refresh': 'Refresh',
  'ops.backend.copyDiagnostics': 'Copy diagnostics',
  'ops.backend.refreshing': 'Refreshing…',
  'ops.backend.autoRefresh': 'Auto-refresh: 30s while visible',
  'ops.diagnostics.copied': 'Diagnostics copied to clipboard',
  'ops.diagnostics.copyFailed': 'Failed to copy diagnostics',

  'ops.storage.title': 'Storage',
  'ops.storage.description':
    'DuckDB files under data/ — the main database, per-chain event databases and the solc compiler cache.',
  'ops.storage.unavailable':
    'Storage status unavailable — the data/ directory could not be scanned.',
  'ops.storage.mainDatabase': 'Main database',
  'ops.storage.sizeUnknown': 'size unknown',
  'ops.storage.perChainDbs': 'Per-chain event DBs',
  'ops.storage.solcCache': 'Solc cache',
  'ops.storage.fileCount.one': '{num} file',
  'ops.storage.fileCount.other': '{num} files',
  'ops.storage.solcValue.one': '{num} file, {size}',
  'ops.storage.solcValue.other': '{num} files, {size}',
  'ops.storage.empty':
    'No per-chain event databases yet — created when event indexing runs.',
  'ops.storage.col.chain': 'Chain',
  'ops.storage.col.type': 'Type',
  'ops.storage.col.size': 'Size',
  'ops.storage.col.modified': 'Modified',
  'ops.storage.idUnknownTitle': 'File name does not match the documented {pattern} pattern',
  'ops.storage.idUnknown': '(id unknown)',

  'ops.indexing.title': 'Event indexing',
  'ops.indexing.description':
    'Indexing ranges per chain by status, from the main database — the scope is the ranges this operator configured, not contract lifetimes.',
  'ops.indexing.unavailable':
    'Indexing status unavailable — the indexing_ranges table could not be read.',
  'ops.indexing.empty':
    'No indexing ranges configured yet — create them from a contract\'s Events tab.',
  'ops.indexing.rangeCount.one': '{num} range: {counts}',
  'ops.indexing.rangeCount.other': '{num} ranges: {counts}',

  'ops.watch.title': 'Watch subscriptions',
  'ops.watch.description':
    'Server-side address watching (watch_subscriptions table, read directly), with each subscription\'s webhook delivery flag.',
  'ops.watch.unavailable':
    'Watch status unavailable — the watch_subscriptions table could not be read (migrations apply at server boot; restart the backend, and check the server logs if this persists).',
  'ops.watch.empty': 'No watch subscriptions on this backend.',
  'ops.watch.row': '{chain} · {address}',
  'ops.watch.webhookConfigured': 'webhook configured',
  'ops.watch.noWebhook': 'no webhook',

  'ops.rateLimit.title': 'Rate limiting',
  'ops.rateLimit.description':
    'In-process token-bucket totals since the backend started, aggregated per bucket — no per-client data exists in this snapshot.',
  'ops.rateLimit.unavailable': 'Rate-limit status unavailable.',
  'ops.rateLimit.empty': 'No rate limiters registered.',
  'ops.rateLimit.col.bucket': 'Bucket',
  'ops.rateLimit.col.capacity': 'Capacity',
  'ops.rateLimit.col.rate': 'Rate',
  'ops.rateLimit.col.hits': 'Hits',
  'ops.rateLimit.col.rejected': 'Rejected',
  'ops.rateLimit.perMinute': '{rate}/min',

  'ops.deepScan.title': 'Address deep scans',
  'ops.deepScan.description':
    'Persistent, resumable transaction-discovery walks (address_scan_jobs table), counted by status.',
  'ops.deepScan.unavailable':
    'Deep-scan status unavailable — the address_scan_jobs table could not be read.',
  'ops.deepScan.empty': 'No deep-scan jobs recorded.',
  'ops.deepScan.jobCount.one': '{num} job: {counts}',
  'ops.deepScan.jobCount.other': '{num} jobs: {counts}',

  'ops.artifact.title': 'Artifact verification',
  'ops.artifact.description':
    'Local Foundry {out} and Hardhat {buildInfo} artifacts under the server\'s ARTIFACT_DIRS, recompiled and matched against each configured chain\'s runtime bytecode. Only a bytecode match is written to the database — an unmatched artifact is reported and never stored.',
  'ops.artifact.unavailable':
    'Artifact verification status unavailable — the artifact section of the ops summary could not be read.',
  'ops.artifact.rescanButton': 'Rescan artifact directories',
  'ops.artifact.hint.scanning': 'Scanning…',
  'ops.artifact.hint.done': 'Rescan complete — the summary refreshes next.',
  'ops.artifact.hint.ready': 'Scans ARTIFACT_DIRS on the server now.',
  'ops.artifact.hint.disabled': 'Disabled — set ARTIFACT_DIRS on the server first.',
  'ops.artifact.lastScan': 'Last scan',
  'ops.artifact.noScanYet': 'No scan yet',
  'ops.artifact.scanDuration': 'Scan duration',
  'ops.artifact.ms': '{ms} ms',
  'ops.artifact.scanState': 'Scan state',
  'ops.artifact.state.running': 'running',
  'ops.artifact.state.idle': 'idle',
  'ops.artifact.counts': 'Counts',
  'ops.artifact.counts.artifacts': 'Artifacts',
  'ops.artifact.counts.verified': 'Verified',
  'ops.artifact.counts.alreadyVerified': 'Already verified',
  'ops.artifact.counts.unmatched': 'Unmatched',
  'ops.artifact.counts.skipped': 'Skipped',
  'ops.artifact.counts.errors': 'Errors',
  'ops.artifact.directories': 'Directories',
  'ops.artifact.watched': 'watched',
  'ops.artifact.missing': 'missing — not found on disk',
  'ops.artifact.scanFailed': 'Last scan failed: {error}',
  'ops.artifact.chainErrors': 'Chain errors',
  'ops.artifact.empty': 'No build artifacts found in the configured directories.',
  'ops.artifact.truncated': 'Showing first {shown} of {total} artifacts.',
  'ops.artifact.unconfigured':
    'Artifact auto-verification is off — {dirs} is not set on the server. Set it to a comma-separated list of Foundry {out} or Hardhat {buildInfo} directories and restart to have local builds matched against on-chain bytecode.',
  'ops.artifact.tier': 'tier: {tier}',
  'ops.artifact.chainLink': '{chain} · {address}',
  'ops.artifact.status.verified': 'verified',
  'ops.artifact.status.alreadyVerified': 'already-verified',
  'ops.artifact.status.unmatched': 'unmatched',
  'ops.artifact.status.skipped': 'skipped',
  'ops.artifact.status.error': 'error',
  'ops.artifact.error.adminUnset':
    'This backend rejects admin operations while ADMIN_TOKEN is unset. Start the server with ADMIN_TOKEN set, store that token in this browser (⚙ RPC → Admin token) and retry.',
  'ops.artifact.error.unreachable': 'The backend is unreachable — nothing was rescanned.',
  'ops.artifact.rescan.summary':
    'Rescan finished — {checked} checked: {verified} verified, {already} already verified, {unmatched} unmatched, {skipped} skipped, {errors}.',
  'ops.artifact.rescan.checked.one': '{num} artifact',
  'ops.artifact.rescan.checked.other': '{num} artifacts',
  'ops.artifact.rescan.errors.one': '{num} error',
  'ops.artifact.rescan.errors.other': '{num} errors',

  'ops.backup.title': 'Backup & durability',
  'ops.backup.description':
    'Server data and browser-local data are different things and back up differently.',
  'ops.backup.serverDataLead': 'Server data',
  'ops.backup.serverData':
    '{strong} lives in one DuckDB under data/: contract sources, storage layouts, indexed events and ranges, address labels, watch subscriptions, custom chains, RPC configs, the signature cache and the count-bounded browse cache. Event indexes are hours of compute: stop the server and copy the data/ directory for a cold backup.',
  'ops.backup.browserDataLead': 'Browser-local data',
  'ops.backup.browserData':
    '{strong} lives in this browser only: theme, value unit, IPFS gateway, custom ABIs, search history and chain bookkeeping. It exports — together with server labels, custom chains and RPC endpoint overrides — from Settings → Backup & restore. The dev-chain reset flow clears the chain’s cached rows (sources, layouts, browse cache) AND its index (events, ranges, deep-scan rows); caches refetch and the index rebuilds by re-indexing.',

  'ops.uninstall.title': 'Uninstall — erase server data',
  'ops.uninstall.description':
    'The in-server equivalent of {cmd}: deletes every file this explorer wrote and exits the backend process. Requires the server\'s admin token (fails closed without one) and a typed confirmation.',
  'ops.uninstall.body':
    'Removes the main DuckDB (verified sources, labels, custom chains, RPC configs, indexed events), the per-chain event databases, the solc cache and the IDE scratch dir. Browser-local data (theme, IPFS gateway, custom ABIs, search history) is not touched — clear site data to remove those. The watchlist and address annotations ARE server data, so erasing the database removes them too. Nothing happens until you confirm.',
  'ops.uninstall.button': 'Erase server data…',
  'ops.uninstall.dialogTitle': 'Erase server data',
  'ops.uninstall.accepted':
    'Erasure scheduled — the backend is shutting down: it closes its databases, deletes the files listed above and exits. This page goes offline within seconds; restart later with {cmd}.',
  'ops.uninstall.close': 'Close',
  'ops.uninstall.loading': 'Enumerating what would be deleted…',
  'ops.uninstall.previewRow.one': '{size} · {num} file',
  'ops.uninstall.previewRow.other': '{size} · {num} files',
  'ops.uninstall.notPresent': 'not present',
  'ops.uninstall.nothing': 'Nothing to delete — no explorer data exists on disk.',
  'ops.uninstall.total': 'Total: {size} across {count} files.',
  'ops.uninstall.note':
    'The backend process exits right after erasing — every panel on this page goes offline. This cannot be undone.',
  'ops.uninstall.confirmLabel': 'Type {phrase} to confirm',
  'ops.uninstall.execute': 'Erase everything',
  'ops.uninstall.error.adminUnset':
    'This backend has no ADMIN_TOKEN configured, so it rejects every uninstall request by design — erasing all server data fails closed, and the server cannot authorize anyone. Start the server with ADMIN_TOKEN set and reload this page, or run my-block-explorer uninstall in a terminal (it deletes the same files).',
  'ops.uninstall.error.unreachable':
    'The backend is unreachable — it may already be shutting down. Nothing was confirmed.',
  'ops.uninstall.toast.scheduled':
    'Erasure scheduled — the backend is shutting down and exits after deleting.',

  'ops.packs.title': 'Metadata packs',
  'ops.packs.description':
    'Catalog-only distribution: the app ships only the catalog below. No pack data is downloaded automatically — a pack\'s datasets are fetched from its source and imported on the server only when you click Install.',
  'ops.packs.unavailable': 'Metadata packs unavailable — {error}',
  'ops.packs.retry': 'Retry packs',
  'ops.packs.loading': 'Loading metadata packs…',
  'ops.packs.empty': 'No metadata packs are known to this backend.',
  'ops.packs.field.source': 'Source',
  'ops.packs.field.license': 'License',
  'ops.packs.field.datasets': 'Datasets',
  'ops.packs.field.items': 'Items',
  'ops.packs.install': 'Install',
  'ops.packs.reinstall': 'Reinstall',
  'ops.packs.remove': 'Remove',
  'ops.packs.status.notInstalled': 'Not installed',
  'ops.packs.status.notInstalledLeft': 'Not installed — no longer in the catalog',
  'ops.packs.status.installed': 'Installed',
  'ops.packs.status.items.one': '{num} item',
  'ops.packs.status.items.other': '{num} items',
  'ops.packs.status.updated': 'updated {date}',
  'ops.packs.status.leftCatalog': 'no longer in the catalog',
  'ops.packs.datasets.one': '{num} dataset',
  'ops.packs.datasets.other': '{num} datasets',
  'ops.packs.chainList': 'chain {chains}',
  'ops.packs.installed':
    'Installed {name} — {accepted} items accepted, {skipped} skipped ({duration} ms).',
  'ops.packs.datasetLine': '{label}: {accepted} accepted, {skipped} skipped',
  'ops.packs.removed': 'Removed {name} — its data is gone from this backend.',
  'ops.packs.error.adminToken': 'Set the admin token in ⚙ RPC settings to {action}',
  'ops.packs.error.unreachable':
    'The backend is unreachable — check that it is running and connected.',
  'ops.packs.action.install': 'install packs',
  'ops.packs.action.remove': 'remove packs',
  'ops.packs.action.load': 'load packs',
  'ops.packs.action.exportLabels': 'export labels',
  'ops.packs.action.importLabels': 'import labels',

  'ops.labels.title': 'Labels CSV',
  'ops.labels.hint':
    'Export every address label on this backend as CSV, or import a CSV whose header includes chainId and address (optional label, note). Imported rows become your own user labels. Both directions require the admin token when the server has ADMIN_TOKEN set.',
  'ops.labels.exportButton': 'Export labels CSV',
  'ops.labels.importButton': 'Import labels CSV…',
  'ops.labels.downloaded': 'Labels CSV downloaded.',
  'ops.labels.invalidLine': 'line {line}: {reason}',
  'ops.labels.moreInvalid.one': '…and {num} more invalid row',
  'ops.labels.moreInvalid.other': '…and {num} more invalid rows',
  'ops.labels.imported': 'Imported {imported} label(s) — {invalid} invalid row(s) skipped',
} as const;

export type OpsMessages = typeof ops;
