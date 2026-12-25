// Tokens domain: the token directory list page and the token detail page
// (overview, price history, ABI risk scan, holders, mint/burn, NFT grid).
// English stays byte-identical to the pre-i18n rendering.

export const tokens = {
  'tokens.title': 'Tokens',
  'tokens.caveat.directory':
    'Known tokens on this chain — a curated list plus tokens opened in this browser. Not a complete registry.',
  'tokens.filter.placeholder': 'Filter by symbol, name or address...',
  'tokens.coverage.discovered':
    'A curated list plus tokens opened in this browser; not a complete on-chain registry.',
  'tokens.coverage.enrichmentFailed':
    'Runtime enrichment failed — symbol/decimals/supply values for this render are unavailable or fall back to curation hints.',
  'tokens.coverage.enriched': 'Runtime symbol/name/decimals/supply read via one Multicall3 batch.',
  'tokens.coverage.usd': 'USD values are DefiLlama spot samples, not historical truth.',
  'tokens.error.details': 'Failed to fetch token details',
  'tokens.empty.noMatch': 'No tokens match "{q}"',
  'tokens.empty.none':
    'No known tokens on this chain yet — open a token page to add it here',
  'tokens.col.token': 'Token',
  'tokens.col.standard': 'Standard',
  'tokens.col.price': 'Price',
  'tokens.col.source': 'Source',
  'tokens.provenance.curated': 'Curated',
  'tokens.provenance.viewed': 'Viewed',
  'tokens.filter.count': '{visible} of {total} tokens match "{q}"',

  'token.title': 'Token',
  'token.titleFallback': 'Token',
  'token.notToken.title': 'This address is not a token contract',
  'token.notToken.delegatedEoa':
    'This address is an EIP-7702 delegated account — it borrows code from another contract but is not a token contract itself.',
  'token.notToken.noInterface':
    'A contract is deployed here, but none of the standard token probes (name, symbol, decimals, totalSupply) responded — it is not an ERC-20-style token.',
  'token.notToken.address': 'Address',
  'token.notToken.nextStep': 'Next step',
  'token.viewAsAddress': 'View as address →',
  'token.viewContract': 'View contract page →',
  'token.codeError': 'Could not read on-chain code for this address: {error}',
  'token.checking': 'Checking token contract...',
  'token.readingInterface': 'Reading token interface...',
  'token.interfaceError':
    'Could not read the token interface from the RPC — this is not a verdict on the address. Try again, or use the address and contract views.',

  'token.overview.title': 'Token Overview',
  'token.overview.price': 'Price',
  'token.overview.marketCap': 'Market Cap',
  'token.overview.viaDefiLlama': 'via DefiLlama',

  'token.priceHistory.title': 'Price History',
  'token.priceHistory.via': 'via DefiLlama',
  'token.priceHistory.viaConfidence': 'via DefiLlama · confidence {pct}%',
  'token.priceHistory.windowAria': 'Price history window',
  'token.priceHistory.windowOption': '{days}d',
  'token.priceHistory.loading': 'Loading price history',
  'token.priceHistory.unavailable': 'Price history unavailable — {reason}.',
  'token.priceHistory.chartAria':
    'USD price over the last {days} days via DefiLlama — low {low}, high {high}, latest {latest}',
  'token.priceHistory.latestTitle': 'Latest {price} · {date}',
  'token.priceHistory.spotTitle': 'Live spot {price}',
  'token.priceHistory.low': 'Low',
  'token.priceHistory.high': 'High',
  'token.priceHistory.latest': 'Latest',
  'token.priceHistory.live': 'Live',

  'token.riskScan.title': 'Contract functions (risk scan)',
  'token.riskScan.empty':
    'No mint, pause, blacklist, upgrade, ownership or fee-control functions found in the verified ABI.',
  'token.riskScan.footnote':
    'Static scan of the verified ABI — function presence, not an audit; presence ≠ reachable.',

  'token.holders.title': 'Top Holders (discovered)',
  'token.holders.scanning': 'Scanning token transfers...',
  'token.holders.scanFailed': 'Scan failed — see the Token Transfers section below.',
  'token.holders.empty': 'No holders discovered in the scanned transfers.',
  'token.holders.caveat': 'Discovered from scanned window — may be incomplete',
  'token.holders.caveatExcluded':
    'Discovered from scanned window — may be incomplete (non-ERC-20 rows excluded: {count})',

  'token.mintBurn.title': 'Mint / Burn (discovered)',
  'token.mintBurn.mintEvents': 'Mint events',
  'token.mintBurn.minted': 'Minted',
  'token.mintBurn.burnEvents': 'Burn events',
  'token.mintBurn.burned': 'Burned',
  'token.mintBurn.amountsTitle':
    'Amounts are ERC-20 semantics — not summed for a token of unproven standard',
  'token.mintBurn.caveat': 'Discovered from scanned window — may be incomplete',
  'token.mintBurn.caveatUnproven':
    'Discovered from scanned window — may be incomplete (token standard unproven — events counted, amounts not summed)',

  'token.transfers.title': 'Token Transfers',

  'token.nft.title': 'Items (discovered)',
  'token.nft.caveat':
    'Showing up to {limit} items discovered from scanned transfers — not the full collection supply.',
  'token.nft.tileTitle': 'token id {id} — click to copy the id',
  'token.nft.tileAria': 'token id {id}, copy the id',
  'token.nft.altFallback': 'token {id}',
  'token.nft.noMetadataTitle': 'the contract has no resolvable metadata URI for this token id',
  'token.nft.noMetadata': 'no metadata',
  'token.nft.unavailableTitle':
    'metadata could not be fetched (transport failure) — retryable',
  'token.nft.unavailable': 'metadata unavailable',
  'token.nft.retrying': 'retrying…',
  'token.nft.retry': 'retry',
  'token.nft.burnedTitle':
    'more units burned than minted within the scanned window — net floored at 0',
  'token.nft.burned': 'burned',
  'token.nft.amountTitle': 'net units minted within the scanned window (mints minus burns)',
} as const;

export type TokensMessages = typeof tokens;
