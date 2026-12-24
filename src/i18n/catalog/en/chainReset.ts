// Chain reset detection banner, its clear confirmation note/toast and the honest
// failure fallback. Counts use tPlural over the `.one` / `.other` unit pairs.

export const chainReset = {
  'chainReset.lead': 'This chain looks like it was reset — cached contract data may be stale.',
  'chainReset.headMoved':
    'The head moved backwards (block {stored} → {current}), which usually means the node was reset (anvil/hardhat).',
  'chainReset.detail':
    'Cached contract sources, storage layouts and browse-cache rows for this chain were captured before the reset and may describe a chain that no longer exists. Clearing drops those entries for this chain; they are refetched on demand. Already-indexed event data is kept.',
  'chainReset.clear': 'Clear cached data',
  'chainReset.dismiss': 'Dismiss',
  'chainReset.clearedNote':
    'Cleared {sources} {sourceUnit}, {layouts} {layoutUnit} and {rows} {rowUnit} for this chain — they will be refetched on demand.',
  'chainReset.unit.source.one': 'contract source',
  'chainReset.unit.source.other': 'contract sources',
  'chainReset.unit.layout.one': 'storage layout',
  'chainReset.unit.layout.other': 'storage layouts',
  'chainReset.unit.row.one': 'browse-cache row',
  'chainReset.unit.row.other': 'browse-cache rows',
  'chainReset.toastCleared':
    'Cleared {sources} {sourceUnit}, {layouts} {layoutUnit} and {rows} {rowUnit} — they will be refetched on demand.',
  'chainReset.unit.cachedSource.one': 'cached contract source',
  'chainReset.unit.cachedSource.other': 'cached contract sources',
  'chainReset.toastIndexed':
    'Indexed side cleared: {events} {eventUnit} across {ranges} {rangeUnit}, {scans} {scanUnit}.',
  'chainReset.toastJoin': '{first} {second}',
  'chainReset.unit.eventRow.one': 'event row',
  'chainReset.unit.eventRow.other': 'event rows',
  'chainReset.unit.range.one': 'range',
  'chainReset.unit.range.other': 'ranges',
  'chainReset.unit.scan.one': 'deep-scan job',
  'chainReset.unit.scan.other': 'deep-scan jobs',
  'chainReset.clearError':
    'Could not clear the cached data — the explorer API is unreachable or returned an error.',
} as const;

export type ChainResetMessages = typeof chainReset;
