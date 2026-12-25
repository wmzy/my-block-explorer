// Contracts list domain: the cached-contract directory page (/chain/:chainId/contracts).
// English stays byte-identical to the pre-i18n rendering.

export const contractsList = {
  'contractsList.title': 'Contracts',
  'contractsList.filter.placeholder': 'Filter by name or address prefix...',
  'contractsList.sourceNote':
    'Cached contract sources on this explorer — open a contract page to cache more.',
  'contractsList.coverage.failed':
    'Contract directory: the backend read failed for this render — the cached-contract list is not shown and nothing is claimed about it.',
  'contractsList.coverage.cached':
    'Lists the contract sources this explorer has cached — not an enumeration of the chain’s verified set.',
  'contractsList.error.fetch': 'Failed to fetch contracts',
  'contractsList.empty.noMatch': 'No cached contracts match "{q}"',
  'contractsList.empty.page': 'No cached contracts on this page — go back',
  'contractsList.empty.none':
    'No cached contracts yet — open a contract page to cache its source',
  'contractsList.col.name': 'Name',
  'contractsList.col.address': 'Address',
  'contractsList.col.verification': 'Verification',
  'contractsList.col.cached': 'Cached',
  'contractsList.verified': 'Verified',
  'contractsList.unverified': 'Unverified',
  'contractsList.pageInfo': 'Page {page} • {total} cached contracts',
} as const;

export type ContractsListMessages = typeof contractsList;
