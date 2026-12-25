// Signatures domain: the chainless signature lookup tool (selector / topic0 resolution)
// including the query classifier guidance.
// English stays byte-identical to the pre-i18n rendering.

export const signatures = {
  'signatures.title': 'Signatures',
  'signatures.pageInfo':
    'Function selectors and event topic0 hashes resolved against the openchain signature registry through this explorer\'s backend cache. Not chain-scoped — a selector hashes the same canonical text on every chain.',
  'signatures.placeholder': 'Function selector (0x + 8 hex) or event topic0 (0x + 64 hex)',
  'signatures.queryAria': 'Signature lookup query',
  'signatures.lookUp': 'Look up',
  'signatures.dataSourceNote':
    'Sourced from the openchain signature registry (public submissions — a miss is not proof no signature exists). Lookups are not recorded in search history.',
  'signatures.idleHint':
    'Enter a function selector or an event topic0 to resolve it. The events table’s “Look up topic0” chips link here pre-filled.',
  'signatures.nameGuidance':
    'Name search needs an exact signature — enter a 4-byte selector or 32-byte topic0. This explorer’s backend resolves exact selectors only; it cannot search the registry by name fragment.',

  'signatures.section.functions': 'Functions',
  'signatures.section.events': 'Events',
  'signatures.section.aria': '{title} signatures',
  'signatures.inapplicable.topic0':
    'This query is an event topic0 — function selectors (0x + 8 hex characters) resolve here.',
  'signatures.inapplicable.selector':
    'This query is a function selector — event topic0 hashes (0x + 64 hex characters) resolve here.',

  'signatures.error.lookupFailed': 'Signature lookup failed',
  'signatures.unavailable':
    'Lookup unavailable right now — the backend could not get an answer from the openchain registry. This is a temporary failure, not a “no match” result.',
  'signatures.retryLookup': 'Retry lookup',
  'signatures.noMatch': 'No match in the openchain registry.',
  'signatures.noMatchNote':
    'The registry is a public submissions database — a miss here is not proof that no signature exists.',

  'signatures.invalid.empty':
    'Enter a 4-byte function selector (0x + 8 hex characters) or a 32-byte event topic0 (0x + 64 hex characters).',
  'signatures.invalid.notHex':
    '"{query}" has the 0x prefix but contains characters that are not hexadecimal.',
  'signatures.invalid.wrongLength':
    '"{query}" is {length} hex characters after 0x — a function selector is exactly 8 and an event topic0 exactly 64. Lengths are strict: zero-padding or truncating a value would name a different selector, so enter the exact-width form.',
  'signatures.invalid.noPrefix':
    '"{query}" looks like a hex value without its 0x prefix — add it (and mind the exact 8-or-64 length) to look the value up.',
  'signatures.invalid.notSyntax':
    '"{query}" is neither a 0x-prefixed selector/topic0 nor signature syntax (letters, digits, _ [ ] , ( )).',
} as const;

export type SignaturesMessages = typeof signatures;
