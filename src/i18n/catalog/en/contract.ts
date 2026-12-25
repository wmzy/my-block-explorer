// Contract core domain: contract page shell, info card, tab bar, proxy detection,
// coverage detail strings, page states, notices, IDE launcher and RPC error card.
// English stays byte-identical to the pre-i18n rendering.

export const contract = {
  'contract.title': 'Contract Source Code',
  'contract.loading': 'Loading contract information...',
  'contract.invalidTarget': 'Invalid contract address or chain ID',
  'contract.errorPrefix': 'Error:',
  'contract.cacheCleared': 'Cache cleared — reloading source',
  'contract.clearCacheFailed':
    'Failed to clear cache — the explorer API is unreachable or returned an error.',

  // Info card.
  'contract.info.title': 'Contract Information',
  'contract.info.refreshing': 'Refreshing...',
  'contract.info.forceRefresh': '↻ Force Refresh',
  'contract.info.conflict':
    'Conflicting implementations — on-chain proxy signals disagree about this contract\'s implementation. Do not trust a single source; the proxy may be malformed or spoofed.',
  'contract.info.unknown': 'Unknown',
  'contract.info.evmVersion': '(EVM: {evm})',
  'contract.info.enabled': 'Enabled',
  'contract.info.disabled': 'Disabled',
  'contract.info.optimizationRuns': '({runs} runs)',
  'contract.info.gasNotRecorded': 'Creation gas not recorded by the indexer',
  'contract.info.verifiedAtSourcify': 'Verify at Sourcify ↗',
  'contract.info.hideVerification': 'Hide in-page verification',
  'contract.info.showVerification': 'Verify in this page',
  'contract.info.verifiedHint':
    'Verified there? ↻ Force Refresh above pulls it in immediately',
  'contract.info.hideLocalTrust': 'Hide local trust panel',
  'contract.info.manageLocalTrust': 'Manage local trust mark',
  'contract.info.localTrustHint':
    'A locally-pasted annotation — manage or remove it in this page',

  'contract.field.contractName': 'Contract Name',
  'contract.field.verificationStatus': 'Verification Status',
  'contract.field.verifyThis': 'Verify this contract',
  'contract.field.localTrustMark': 'Local Trust Mark',
  'contract.field.verificationSource': 'Verification Source',
  'contract.field.compilerVersion': 'Compiler Version',
  'contract.field.optimization': 'Optimization',
  'contract.field.proxyType': 'Proxy Type',
  'contract.field.facets': 'Facets',
  'contract.field.implementation': 'Implementation',
  'contract.field.creationTransaction': 'Creation Transaction',
  'contract.field.creationBlock': 'Creation Block',
  'contract.field.creator': 'Creator',
  'contract.field.creationTime': 'Creation Time',
  'contract.field.gasUsed': 'Gas Used',
  'contract.field.creationInfo': 'Creation Info',

  'contract.verificationStatus.verified': 'verified',
  'contract.verificationStatus.partial': 'partial',
  'contract.verificationStatus.unverified': 'unverified',

  // Verification sources.
  'contract.source.sourcify.label': 'Sourcify — independent verification',
  'contract.source.sourcify.title':
    'Source matched independently by the Sourcify verification service (verify.sourcify.dev)',
  'contract.source.blockscan.label': 'Blockscan — third-party source cache',
  'contract.source.blockscan.title':
    'Source served from Blockscan’s cross-explorer cache (vscode.blockscan.com) — not independently verified',
  'contract.source.manual.label': 'Manual (local trust)',
  'contract.source.manual.title':
    'ABI/source pasted locally and stored in this explorer’s database — a local trust annotation, not cryptographic verification',
  'contract.source.localCompile.label': 'Local compile — bytecode matched',
  'contract.source.localCompile.title':
    'Source recompiled locally with the official solc build and matched against the on-chain runtime bytecode (a metadata-hash difference alone was tolerated and reported)',
  'contract.source.artifact.label': 'Build artifact — bytecode matched',
  'contract.source.artifact.title':
    'Source auto-matched from a local Foundry/Hardhat build artifact (ARTIFACT_DIRS): recompiled with the official solc build and matched against the on-chain runtime bytecode — no pasting needed',

  // Proxy type display labels.
  'contract.proxyType.transparent': 'EIP-1967 Transparent Proxy',
  'contract.proxyType.uups': 'UUPS Proxy',
  'contract.proxyType.beacon': 'Beacon Proxy',
  'contract.proxyType.minimal': 'Minimal Proxy',
  'contract.proxyType.zeppelinos': 'ZeppelinOS Proxy',
  'contract.proxyType.gnosisSafe': 'Gnosis Safe Proxy',
  'contract.proxyType.diamond': 'Diamond (EIP-2535) Proxy',
  'contract.proxyType.eip1167': 'EIP-1167 Clone Proxy',
  'contract.proxyType.eip7702': 'EIP-7702 Delegation',
  'contract.proxyType.unknown': 'Unknown Proxy',
  'contract.proxyType.custom': '{type} Proxy',

  // Proxy detection card.
  'contract.proxy.title': 'Proxy Detection',
  'contract.proxy.conflict':
    'Conflicting implementations — on-chain signals disagree about this proxy\'s implementation. Do not trust a single source; the proxy may be malformed or spoofed.',
  'contract.proxy.field.proxyKind': 'Proxy Kind',
  'contract.proxy.inferred': 'inferred',
  'contract.proxy.inferredSuffix': '(inferred)',
  'contract.proxy.notResolved': 'Not resolved',
  'contract.proxy.field.detectedVia': 'Detected Via',
  'contract.proxy.footnote': 'Detected on-chain via {via} — not verified source data.',
  'contract.proxy.footnoteInferred':
    'Detected on-chain via {via} (inferred) — not verified source data.',
  'contract.proxy.footnoteConflict':
    'Conflicting on-chain signals — not verified source data.',
  'contract.proxy.kind.eip1967': 'EIP-1967 Proxy',
  'contract.proxy.kind.eip1822': 'EIP-1822 Proxy',
  'contract.proxy.kind.beacon': 'Beacon (EIP-1967) Proxy',
  'contract.proxy.kind.eip1167': 'Minimal (EIP-1167) Proxy',
  'contract.proxy.kind.zeppelinos': 'ZeppelinOS Proxy',
  'contract.proxy.kind.gnosisSafe': 'Gnosis Safe Proxy',
  'contract.proxy.kind.implementationGetter': 'Implementation Getter Proxy',
  'contract.proxy.kind.diamond': 'Diamond (EIP-2535) Proxy',
  'contract.proxy.kind.eip7702': 'EIP-7702 Delegated Account',
  'contract.proxy.via.bytecode': 'runtime bytecode pattern',
  'contract.proxy.via.storageSlot': 'implementation storage slot',
  'contract.proxy.via.beaconSlot':
    'beacon storage slot + implementation() call on the beacon',
  'contract.proxy.via.getter': 'implementation() / masterCopy() getter call',
  'contract.proxy.via.loupe': 'facetAddresses() loupe call',
  'contract.proxy.via.slotZero': 'storage slot 0 fallback',

  // Tab bar.
  'contract.tab.source': 'Source Code',
  'contract.tab.abi': 'ABI',
  'contract.tab.events': 'Events',
  'contract.tab.eventsWithCount': 'Events ({count})',
  'contract.tab.storage': 'Storage',
  'contract.tab.interact': 'Interact',
  'contract.tab.customAbi': 'Custom ABI',
  'contract.tab.customAbiActiveTitle': 'ABI views are using your pasted custom ABI',
  'contract.tab.customAbiShadowedTitle':
    'Your pasted custom ABI is stored but not used while a verified source is available',
  'contract.tab.clearCustomAbi': 'Clear custom ABI',
  'contract.tab.view': 'View:',
  'contract.tab.viewProxy': 'Proxy',
  'contract.tab.viewImplementation': 'Implementation',

  // Tab panels.
  'contract.tab.pasteAbiToUnlock': 'Paste an ABI to unlock this tab',
  'contract.tab.implUnverifiedAbi':
    'Implementation not verified — paste its ABI, or switch to the Proxy view to use the proxy\'s own ABI.',
  'contract.tab.noAbiAvailable':
    'No ABI is available for this contract. Use the custom ABI panel below the tab bar to paste one.',
  'contract.tab.implSource': 'Implementation Source ({name})',
  'contract.tab.proxySource': 'Proxy Contract Source',
  'contract.tab.sourceCode': 'Source Code',
  'contract.tab.noSourceCode': 'No source code available',
  'contract.tab.implAbi': 'Implementation ABI ({name})',
  'contract.tab.proxyAbi': 'Proxy Contract ABI',
  'contract.tab.contractAbi': 'Contract ABI',
  'contract.tab.customAbiProvenance': 'Custom ABI (this browser)',
  'contract.tab.noAbiScreen': 'No ABI available',
  'contract.tab.pasteEventsAbi': 'Paste an ABI with event definitions',
  'contract.tab.implUnverifiedEvents':
    'Implementation not verified — paste its ABI with event definitions, or switch to the Proxy view to use the proxy\'s own ABI.',
  'contract.tab.noAbiEvents':
    'No ABI is available for this contract. Use the custom ABI panel below the tab bar to paste an ABI with event definitions to decode and filter events.',
  'contract.tab.noEventDefinitions':
    'The current ABI has no event definitions. Paste an ABI with event definitions to decode and filter events.',

  // Page states.
  'contract.unlock.switchToProxy': 'Switch to Proxy view',
  'contract.unlock.openCustomAbi': 'Open custom ABI panel',
  'contract.notAContract.title': 'This address is not a contract on this chain',
  'contract.notAContract.address': 'Address',
  'contract.notAContract.addressType': 'Address type',
  'contract.notAContract.notContract': 'Not a contract',
  'contract.notAContract.nextStep': 'Next step',
  'contract.notAContract.viewAsAddress': 'View as address →',
  'contract.notAContract.caveat':
    'This address holds no on-chain code — it is an externally owned account (EOA), or no contract is deployed at it on this chain.',

  // Notices.
  'contract.notice.shadowed':
    'This contract is now verified server-side — your pasted custom ABI is no longer used.',
  'contract.notice.clearCustomAbi': 'Clear custom ABI',
  'contract.notice.keep': 'Keep',
  'contract.notice.diamond':
    'Diamond proxy — {count} facets. Source, ABI, Events and Storage below show facet[0] only; Interact merges every facet\'s ABI.',

  // Open in IDE.
  'contract.ide.openIn': 'Open in {ide}',
  'contract.ide.openInMenu': 'Open in IDE ▾',
  'contract.ide.opening': 'Opening...',
  'contract.ide.opened': 'Opened!',
  'contract.ide.failed': 'Failed to open in IDE. Please check that your IDE is running.',
  'contract.ide.failedWithMessage': 'Failed to open in IDE: {message}',
  'contract.ide.adminTokenRequired':
    'Failed to open in IDE: requires admin token — set it via ⚙️ RPC → Admin token. The server must have ADMIN_TOKEN configured.',

  // Verification shared errors.
  'contract.verify.apiUnreachable':
    'The explorer API is unreachable — start the backend (or fix its address in ⚙ RPC settings) and try again.',

  // Inferred ABI hook.
  'contract.inferred.noBytecode': 'no bytecode found at this address',
  'contract.inferred.unknownError': 'Unknown error',

  // Coverage detail strings.
  'contract.coverage.source.failed':
    'Source & ABI: the verification lookup failed — the explorer API is unreachable or errored',
  'contract.coverage.source.loading': 'Source & ABI: loading verification status…',
  'contract.coverage.source.verified':
    'Source & ABI: verified — cached verification artifacts (immutable once indexed)',
  'contract.coverage.source.partial':
    'Source & ABI: partially verified — cached artifacts (immutable once indexed)',
  'contract.coverage.source.unverified':
    'Source & ABI: not verified — no server source or ABI; paste a custom ABI below or verify at Sourcify (linked in the info card)',
  'contract.coverage.source.unknown': 'Source & ABI: verification status unknown',
  'contract.coverage.events':
    'Events: your local event index (DuckDB) — coverage spans the configured indexing ranges only; the Events tab shows the live coverage bar',
  'contract.coverage.storage.cached':
    'Storage layout: cached server-side — verified layouts or bytecode inference; opens on the Storage tab',
  'contract.coverage.storage.failed':
    'Storage layout: unavailable — the lookup failed (see the Storage tab)',
  'contract.coverage.storage.loading': 'Storage layout: loading…',
  'contract.coverage.storage.inferred':
    'Storage layout: inferred from bytecode (unverified contract) — names and types are best-effort, not verified artifacts',
  'contract.coverage.storage.artifact':
    'Storage layout: cached verification artifact (immutable once indexed)',
  'contract.coverage.storage.missing': 'Storage layout: not available for this contract',

  // RPC function error card.
  'contract.rpcError.title': 'RPC call failed',
  'contract.rpcError.content': '{fn} failed on {chain}.',
  'contract.rpcError.chainInfo': '{chain} (Chain ID:{id})',
  'contract.rpcError.details': 'Error details:',
  'contract.rpcError.possibleSolutions': '💡 Possible solutions:',
  'contract.rpcError.configureRpc': 'Configure {chain} RPC',
  'contract.rpcError.fn.getContractCreationInfo': 'Contract creation query',
  'contract.rpcError.fn.getEvents': 'Event log query',
  'contract.rpcError.fn.getStorageAt': 'Storage slot query',
  'contract.rpcError.suggestion.creation.1':
    'The current RPC node may not support historical state queries',
  'contract.rpcError.suggestion.creation.2':
    'Consider configuring an archive-mode RPC node',
  'contract.rpcError.suggestion.creation.3':
    'Try an RPC from a provider such as Alchemy or Infura',
  'contract.rpcError.suggestion.creation.4':
    'Some free RPC nodes restrict access to historical data',
  'contract.rpcError.suggestion.events.1':
    'The current RPC node may limit the block range for event queries',
  'contract.rpcError.suggestion.events.2':
    'Reduce the queried block range or configure a more capable RPC node',
  'contract.rpcError.suggestion.events.3': 'Some RPC nodes cap a single query at 1000 blocks',
  'contract.rpcError.suggestion.events.4':
    'Configure an RPC node that supports wide-range queries',
  'contract.rpcError.suggestion.storage.1':
    'The current RPC node may not support storage slot queries',
  'contract.rpcError.suggestion.storage.2':
    'Proxy contract detection requires an RPC node that supports eth_getStorageAt',
  'contract.rpcError.suggestion.storage.3': 'Use a full node or a professional RPC service',
  'contract.rpcError.suggestion.default.1':
    'The current RPC node may have capability limitations',
  'contract.rpcError.suggestion.default.2':
    'Consider configuring a more stable, fully featured RPC node',
  'contract.rpcError.suggestion.default.3': 'Try keeping multiple RPC nodes as fallbacks',
} as const;

export type ContractMessages = typeof contract;
