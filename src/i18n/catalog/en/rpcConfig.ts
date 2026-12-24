// Settings modal (RpcConfig.tsx): RPC node status, presets and the custom-node form,
// the admin token, the IPFS gateway and backup & restore. The Language section lives in
// settings.*. English stays byte-identical to the pre-i18n rendering; CLI commands,
// URLs and ADMIN_TOKEN are kept verbatim in every locale.

export const rpcConfig = {
  'rpcConfig.title': '{chainName} RPC Configuration',
  'rpcConfig.coverageLegendLink': 'Coverage levels explained',
  'rpcConfig.action.cancel': 'Cancel',

  'rpcConfig.status.heading': 'Current status',
  'rpcConfig.status.usingCustom': '✅ Using a custom RPC node',
  'rpcConfig.status.usingDefault': '🔄 Using the default RPC node',
  'rpcConfig.status.eventRange': '📊 Event query range: {count} blocks',
  'rpcConfig.status.revert': 'Revert to default',
  'rpcConfig.status.confirmRemove':
    'Are you sure you want to remove the custom RPC configuration? It will revert to using the default node.',
  'rpcConfig.status.toastReverted': 'Reverted to default RPC node.',
  'rpcConfig.status.toastRemoveFailed': 'Failed to remove configuration.',

  'rpcConfig.recommended.heading': 'Recommended nodes',
  'rpcConfig.recommended.description': 'Pick a trusted RPC provider for better speed and stability',

  'rpcConfig.custom.heading': 'Custom node',
  'rpcConfig.custom.description': 'If you have a private RPC node or one from another provider',
  'rpcConfig.custom.add': 'Add custom RPC',
  'rpcConfig.custom.globalEffectHint':
    'Saved RPC configs apply to this backend for ALL users, not just this browser.',
  'rpcConfig.custom.formHeading': 'Add a custom RPC node',
  'rpcConfig.custom.nameLabel': 'Node name',
  'rpcConfig.custom.namePlaceholder': 'e.g. My private node',
  'rpcConfig.custom.urlLabel': 'RPC URL',
  'rpcConfig.custom.urlPlaceholder': 'https://your-rpc-endpoint.com',
  'rpcConfig.custom.maxRangeLabel': 'Max event query range (optional)',
  'rpcConfig.custom.maxRangePlaceholder': 'e.g. 5000 (leave empty to auto-detect)',
  'rpcConfig.custom.maxRangeHint':
    'Maximum block range per event query. Smaller values are more stable; larger values are faster but may time out.',
  'rpcConfig.custom.submit': 'Test & save',
  'rpcConfig.custom.submitting': 'Testing & saving...',
  'rpcConfig.custom.toastTestFailed':
    'RPC test failed: {error}\n\nRecommended to verify RPC using:\ncast chain-id --rpc-url {url}\ncast block-number --rpc-url {url}',
  'rpcConfig.custom.toastChainMismatch':
    'Chain ID mismatch!\nExpected: {expected}\nActual: {actual}\n\nPlease confirm the RPC URL corresponds to the correct chain.',
  'rpcConfig.custom.confirmNoHistory':
    'Warning: This RPC node does not support historical block data queries, which may affect contract creation info and other features.\n\nDo you want to continue saving anyway?',
  'rpcConfig.custom.confirmLargeRange':
    'Event query range set to {count} blocks, which may cause query timeout.\n\nRecommended setting is below 5000. Continue anyway?',
  'rpcConfig.custom.toastSaved': 'RPC configuration saved successfully!',
  'rpcConfig.custom.toastSaveFailed':
    'Failed to save configuration. Please check your network connection.',

  'rpcConfig.test.success': '✅ {state} (latency: {latency} ms)',
  'rpcConfig.test.successState': 'Connection successful',
  'rpcConfig.test.failed': 'Connection failed',
  'rpcConfig.test.chainId': '🔗 Chain ID: {id} {mark}',
  'rpcConfig.test.history': '📚 Historical data:{status}',
  'rpcConfig.test.historySupported': '✅ supported',
  'rpcConfig.test.historyUnsupported': '❌ not supported',
  'rpcConfig.test.recommendedRange': '📊 Recommended event range:{count} blocks',
  'rpcConfig.test.verifyCommands':
    'Verification commands:{br}cast chain-id --rpc-url {url}{br}cast block-number --rpc-url {url}',

  'rpcConfig.adminToken.heading': 'Admin token',
  'rpcConfig.adminToken.forbiddenNotice':
    'Saving requires an admin token — the server has ADMIN_TOKEN configured but this browser\'s token is missing or wrong. Enter it below, then retry the save.',
  'rpcConfig.adminToken.label': 'Admin token (stored in this browser)',
  'rpcConfig.adminToken.placeholder': 'Must match the server\'s ADMIN_TOKEN',
  'rpcConfig.adminToken.save': 'Save',
  'rpcConfig.adminToken.clear': 'Clear',
  'rpcConfig.adminToken.toastSaved': 'Admin token saved & verified.',
  'rpcConfig.adminToken.toastRejected':
    'Token saved, but the server rejected it — wrong token, or the server has no ADMIN_TOKEN configured.',
  'rpcConfig.adminToken.toastVerifyFailed': 'Admin token saved, but verification failed.',
  'rpcConfig.adminToken.toastCleared': 'Admin token cleared.',

  'rpcConfig.ipfs.heading': 'IPFS gateway',
  'rpcConfig.ipfs.description':
    'Gateway used to rewrite {scheme} NFT metadata and image URIs into browser-fetchable https URLs. Stored in this browser only.',
  'rpcConfig.ipfs.label': 'IPFS gateway (stored in this browser)',
  'rpcConfig.ipfs.save': 'Save gateway',
  'rpcConfig.ipfs.reset': 'Reset to default',
  'rpcConfig.ipfs.toastSaved': 'IPFS gateway saved.',
  'rpcConfig.ipfs.toastReset': 'IPFS gateway reset to {gateway}.',

  'rpcConfig.backup.heading': 'Backup & restore',
  'rpcConfig.backup.description':
    'Export your address labels, custom chains and this browser\'s preferences (watchlist, theme, language, IPFS gateway, custom ABIs) to one JSON file, and restore them here or on another machine.',
  'rpcConfig.backup.export': 'Export backup',
  'rpcConfig.backup.exporting': 'Exporting…',
  'rpcConfig.backup.restoreFromFile': 'Restore from file…',
  'rpcConfig.backup.fileNotAccepted': 'Backup file not accepted',
  'rpcConfig.backup.messageFileUnreadable': 'The file could not be read.',
  'rpcConfig.backup.messageRestoreFailed': 'Restore failed.',
  'rpcConfig.backup.toastExported': 'Backup exported to explorer-backup.json.',
  'rpcConfig.backup.toastExportedWithNotes': 'Backup exported — with notes:\n{notes}',
  'rpcConfig.backup.toastExportFailed': 'Backup export failed.',
  'rpcConfig.backup.restoreTitle': 'Restore this backup?',
  'rpcConfig.backup.planLabels': '{count} address label(s) will be saved to the backend',
  'rpcConfig.backup.planChains':
    '{count} custom chain(s) will be re-registered (each RPC is probed server-side)',
  'rpcConfig.backup.planRpc': '{count} RPC endpoint override(s) will be saved',
  'rpcConfig.backup.planStorage': '{count} browser preference key(s) will be written',
  'rpcConfig.backup.planStorageOverwrites': '{plan} ({overwrites} overwriting current values)',
  'rpcConfig.backup.nothingToChange': 'Nothing to change — this browser already matches the backup.',
  'rpcConfig.backup.restoring': 'Restoring…',
  'rpcConfig.backup.restoreNow': 'Restore now',
  'rpcConfig.backup.summaryTitle': 'Restore summary',
  'rpcConfig.backup.reportStorage': 'Browser preferences: {written} written',
  'rpcConfig.backup.reportStorageWithFailures': 'Browser preferences: {written} written, {failed} failed',
  'rpcConfig.backup.reportStorageWithReload': '{summary} — reload the page to apply them',
  'rpcConfig.backup.reportLabels': 'Labels: {restored} of {attempted} restored',
  'rpcConfig.backup.reportLabelsAdminDenied':
    '⚠️ Admin token required — labels were not restored. Save the token under "Admin token", then restore again.',
  'rpcConfig.backup.reportLegacyWatchlist.one':
    '⚠️ {count} legacy browser watchlist entry skipped — the old list carried no chain id; re-add them in the Watchlist panel.',
  'rpcConfig.backup.reportLegacyWatchlist.other':
    '⚠️ {count} legacy browser watchlist entries skipped — the old list carried no chain id; re-add them in the Watchlist panel.',
  'rpcConfig.backup.reportChains': 'Custom chains: {registered} of {attempted} registered',
  'rpcConfig.backup.reportChainsAdminDenied':
    '⚠️ Admin token required — custom chains were not registered.',
  'rpcConfig.backup.reportRpc': 'RPC endpoints: {restored} of {attempted} saved',
  'rpcConfig.backup.reportRpcAdminDenied':
    '⚠️ Admin token required — RPC endpoint overrides were not saved.',
} as const;

export type RpcConfigMessages = typeof rpcConfig;
