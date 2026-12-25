// W2 home domain: the Home page (hero, stats, gas panel, latest blocks / transactions
// columns), the Watchlist panels, the GettingStarted onboarding and the unsupported-chain
// state. English is the pre-i18n copy byte for byte; `home.gas.unit.*` is a plural pair.

export const home = {
  'home.hero.title': '{chain} Explorer',
  'home.hero.chainLine': 'Chain ID: {id} · {symbol}',
  'home.hero.testnet': 'Testnet',

  'home.stats.latestBlock': 'Latest Block',
  'home.stats.gasPrice': 'Gas Price',
  'home.stats.txnsInLatestBlock': 'Txns in Latest Block',
  'home.stats.gasUsedLatestBlock': 'Gas Used (latest block)',
  'home.stats.gasPriceValue': '{value} Gwei',
  'home.stats.unavailable': 'Unavailable',

  'home.gas.title': 'Gas',
  'home.gas.chartLabel': 'Base fee per gas, {window}',
  'home.gas.window.one': 'last {count} block · #{oldest}–#{newest}',
  'home.gas.window.other': 'last {count} blocks · #{oldest}–#{newest}',
  'home.gas.windowNoBlocks': 'no blocks',
  'home.gas.baseFee': 'Base fee',
  'home.gas.windowAvg': 'Window avg',
  'home.gas.gwei': '{value} gwei',
  'home.gas.baseFeeTitle': '{value} gwei (newest block in window)',
  'home.gas.windowAvgTitle': '{value} gwei (mean of window)',
  'home.gas.tier.slow': 'Slow',
  'home.gas.tier.standard': 'Standard',
  'home.gas.tier.fast': 'Fast',
  'home.gas.usdTitle': '≈ cost of a plain {gas}-gas transfer at this tier (base fee + tip)',
  'home.gas.estimateTitle':
    'Estimated blocks until a transaction paying this tier\'s tip is included, from the sampled blocks\' paid tips — an estimate, not a promise',
  'home.gas.unit.inclusionBlock.one': '~{count} block (est.)',
  'home.gas.unit.inclusionBlock.other': '~{count} blocks (est.)',
  'home.gas.tiersNote': 'Priority fees · 25/50/75th pct rewards',
  'home.gas.tiersMissing': 'Priority fees not returned by this RPC',
  'home.gas.inclusionNote':
    'Inclusion estimates from the paid tips of the last {count} sampled blocks — never a promise',
  'home.gas.unavailable.unsupportedChain': 'Gas history unavailable from this RPC.',
  'home.gas.unavailable.methodNotSupported':
    'Gas history unavailable from this RPC — this endpoint does not implement eth_feeHistory.',
  'home.gas.unavailable.noBaseFeeData':
    'Gas history unavailable from this RPC — no EIP-1559 base-fee data was returned.',
  'home.gas.unavailable.fetchFailed':
    'Gas history unavailable from this RPC — the fee-history request failed.',

  'home.feed.stale': 'Live data unavailable — showing data from {time}',
  'home.feed.fatal': 'Live data is unavailable and no previous data to show.',
  'home.feed.latestBlocks': 'Latest Blocks',
  'home.feed.latestTransactions': 'Latest Transactions',
  'home.feed.live': 'Live',
  'home.feed.polling': 'Polling',
  'home.feed.liveTitle': 'New blocks arrive over a server-sent event stream as they are mined.',
  'home.feed.pollingTitle':
    'Updating by polling every 12s — the live event stream is unavailable or not connected.',
  'home.feed.blockIcon': 'Bk',
  'home.feed.txIcon': 'Tx',
  'home.feed.miner': 'Miner {address}',
  'home.feed.validatorHidden': 'Validator not exposed by this chain’s RPC',
  'home.feed.txnCount': '{count} txns',
  'home.feed.blockMeta': 'Base fee: {baseFee} Gwei · Size: {size} B',
  'home.feed.viewAllBlocks': 'View all blocks →',
  'home.feed.blockRef': 'Block {number}',
  'home.feed.from': 'From {from}',
  'home.feed.fromTo': 'From {from} → {to}',
  'home.feed.fee': 'Fee: {fee} {symbol}',
  'home.feed.noTransactions': 'No transactions in recent blocks',
  'home.feed.viewAllTransactions': 'View all transactions →',

  'home.watch.title': 'Watchlist — live matches',
  'home.watch.enableNotifications': 'Enable notifications',
  'home.watch.permission.unsupported':
    'Browser notifications are not supported here — matches still appear below.',
  'home.watch.permission.default': 'Matches also appear below.',
  'home.watch.permission.granted': 'Notifications on.',
  'home.watch.permission.denied':
    'Blocked by the browser — re-enable site notifications in the browser settings to get alerts. Matches still appear below.',
  'home.watch.scanFailed':
    'Live matching could not read the newest block — no match claim for it. The next block retries automatically.',
  'home.watch.match': '{address} in block {block} · tx {tx}',
  'home.watch.notificationTitle': 'Watchlist activity',
  'home.watch.activityTitle': 'Watch activity',
  'home.watch.sourceNote':
    'Addresses come from the backend subscriptions below — one source of truth for both halves. Matching runs only while this page is open, against live blocks pushed by the SSE stream, looking at the from/to of each transaction in the newest blocks (first {limit} per block). The backend keeps watching while it runs, whether or not a tab is open.',
  'home.watch.streamDown':
    'Live stream not connected — matching is inactive while the list updates by polling.',
  'home.watch.noteJoin': '{first} {second}',
  'home.watch.serverTitle': 'Watching (local backend)',
  'home.watch.offline':
    'Watching needs the local backend, which is not connected. Start the backend (or fix its address in ⚙ RPC settings) to subscribe addresses; the backend keeps watching while it runs, and this panel tails its feed.',
  'home.watch.unreachable':
    'The backend became unreachable — watching is unavailable until it comes back. Check the backend process or its address in ⚙ RPC settings.',
  'home.watch.loadFailed': 'Could not load subscriptions — {reason}.',
  'home.watch.requestFailed': 'request failed',
  'home.watch.addFailed': 'Failed to add the subscription.',
  'home.watch.clearWebhookFailed': 'Failed to clear the webhook.',
  'home.watch.removeFailed': 'Failed to remove the subscription.',
  'home.watch.addressPlaceholder': '0x… address to watch',
  'home.watch.addressLabel': 'Address to watch',
  'home.watch.labelPlaceholder': 'Label (optional)',
  'home.watch.labelAria': 'Watch label',
  'home.watch.webhookPlaceholder': 'Webhook URL (optional, Discord supported)',
  'home.watch.webhookAria': 'Webhook URL',
  'home.watch.add': 'Add',
  'home.watch.discordHint': 'Discord webhook detected — sends an embed',
  'home.watch.labeledAddress': '{label} · {address}',
  'home.watch.webhookStatus': 'webhook {status}',
  'home.watch.webhookStatusLast': 'webhook {status} · last {time}',
  'home.watch.webhookPending': 'pending',
  'home.watch.webhookOk': 'ok',
  'home.watch.throughBlock': 'through block {block}',
  'home.watch.startNext': 'starting at the next block',
  'home.watch.clearWebhook': 'Clear webhook',
  'home.watch.remove': 'Remove',
  'home.watch.backendNote':
    'Watching runs while your local backend runs; browser notifications arrive while an explorer tab is open. Gaps wider than 200 blocks are skipped and reported. Watching starts at the moment you subscribe — it never walks history. Webhook delivery also runs from the backend while it runs: each watched event is POSTed once (5s timeout, one retry), and each row shows the recorded outcome of its latest delivery — it does not retry until you re-put the subscription.',

  'home.onboarding.title': 'Get started in three steps',
  'home.onboarding.subtitle.connected':
    'Connected to your local backend — the indexed features (event ranges, labels, cached sources, deep scans) are available.',
  'home.onboarding.subtitle.none':
    'No local backend detected yet — the explorer is already browsing your chain through its public RPC. A local backend adds the indexed features.',
  'home.onboarding.close': 'Close getting started',
  'home.onboarding.step.pick.title': 'Pick a network',
  'home.onboarding.step.pick.text':
    'Use the chain selector in the top bar — your last choice is remembered for the next visit, and custom chains are added from the same menu.',
  'home.onboarding.step.explore.title': 'Explore',
  'home.onboarding.step.explore.text': 'Browse the {blocks} or the {contracts} on your chain.',
  'home.onboarding.latestBlocksLink': 'latest blocks',
  'home.onboarding.contractsLink': 'contracts directory',
  'home.onboarding.step.read.title': 'Read the data honestly',
  'home.onboarding.step.read.text':
    'This explorer separates live RPC data from cached, discovered and sampled data — every page says which is which with a coverage chip. Check the chip before you trust a number.',
  'home.onboarding.coverageLink': 'What do the coverage levels mean?',
  'home.onboarding.modesTitle': 'Three ways to run this explorer',
  'home.onboarding.mode.rpcOnly.name': 'RPC-only (no backend)',
  'home.onboarding.mode.rpcOnly.description':
    'Browse blocks, transactions, balances, gas and charts straight from public RPCs — nothing to install.',
  'home.onboarding.mode.localBackend.name': 'Local backend',
  'home.onboarding.mode.localBackend.description':
    'One local command also unlocks event indexing, labels, verified contracts and storage layouts.',
  'home.onboarding.mode.shared.name': 'Shared deployment',
  'home.onboarding.mode.shared.description':
    'Serve one backend to many browsers with ADMIN_TOKEN, a CORS allowlist and Docker.',
  'home.onboarding.docsGuide': 'Full setup guide: {link}',
  'home.onboarding.dontShowAgain': 'Don\'t show again',

  'home.unsupported.invalid':
    'Invalid chain ID: {param} is not a valid chain ID (expected a decimal number like 1 or 11155111), so no chain data can be shown.',
  'home.unsupported.urlValue': 'the value in this URL',
  'home.unsupported.notSupported':
    'Chain not supported: this explorer has no configuration for chain ID {id}, so none of its data can be shown.',
  'home.unsupported.resolving': 'Resolving chain ID {id}…',
  'home.unsupported.opening': 'Opening chain {chain}…',
  'home.unsupported.goMainnet': 'Go to Mainnet',
  'home.unsupported.goChain': 'Go to {chain}',
  'home.unsupported.openSupported': 'Open a supported chain',
  'home.unsupported.chainId': 'Chain ID: {id}',
  'home.unsupported.connectTitle': 'Connect this chain via RPC',
  'home.unsupported.connectHint':
    'Running a chain this explorer does not know (anvil, hardhat, a private node)? Point it at the RPC endpoint — the explorer asks the endpoint for its chain ID and registers everything from there.',
} as const;

export type HomeMessages = typeof home;
