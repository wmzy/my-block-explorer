// English source strings for the app shell: TopNavigation (command-palette trigger,
// chain selector, theme toggle, backend version chip), the add-custom-chain form and
// the ServiceSetup shell (connection badge, degraded / switched-backend banners,
// scanning screen). Byte-identical to the pre-i18n rendering — existing tests pin this copy.

export const shell = {
  'shell.topNavigation.commandPaletteTrigger': 'Command palette ({shortcut})',

  'shell.chainSelector.unnamedChain': 'Chain {id}',
  'shell.chainSelector.testnetBadge': 'Testnet',
  'shell.chainSelector.meta': 'ID: {id} • {symbol}',
  'shell.chainSelector.searchPlaceholder': 'Search chain name, ID, or symbol...',
  // No space before {count}: the pre-i18n JSX rendered `Found` and the count as adjacent
  // text nodes. Kept verbatim so the English output stays byte-identical.
  'shell.chainSelector.foundHint': 'Found{count} chains',
  'shell.chainSelector.keyboardHint': '↑↓ to highlight · Enter to select',
  'shell.chainSelector.listboxLabel': 'Chains',
  'shell.chainSelector.empty': 'No matching chains found',
  'shell.chainSelector.addViaRpc': '+ Add chain via RPC',
  'shell.chainSelector.backToList': '← Back to chain list',

  'shell.themeToggle.label': 'Theme: {mode}. Switch to {next}',
  'shell.themeMode.light': 'light',
  'shell.themeMode.dark': 'dark',
  'shell.themeMode.system': 'system',

  'shell.backendChip.withVersion': 'Backend {url} (v{version})',
  'shell.backendChip.versionUnknown': 'Backend {url} - version unknown',
  'shell.backendChip.offline': 'Backend offline - version unknown',

  'shell.addChain.rpcUrlPlaceholder': 'RPC URL (http://127.0.0.1:8545)',
  'shell.addChain.rpcUrlLabel': 'RPC URL',
  'shell.addChain.namePlaceholder': 'Name (optional)',
  'shell.addChain.nameLabel': 'Chain name',
  'shell.addChain.symbolPlaceholder': 'Symbol',
  'shell.addChain.symbolLabel': 'Native symbol',
  'shell.addChain.decimalsPlaceholder': 'Decimals',
  'shell.addChain.decimalsLabel': 'Native decimals',
  'shell.addChain.submit': 'Add chain',
  'shell.addChain.probing': 'Probing RPC…',
  'shell.addChain.expectedHint':
    'This page targets chain {id} — the network the RPC reports is what gets registered.',
  'shell.addChain.error.rpcUrlRequired': 'Enter the chain’s RPC URL (http or https).',
  'shell.addChain.error.decimalsWhole': 'Decimals must be a whole number (typically 18).',
  'shell.addChain.error.adminToken':
    'This server requires an admin token for chain registration — set it in the ⚙ RPC panel, then retry.',
  'shell.addChain.error.failed': 'Adding the chain failed.',

  'shell.connectionStatus.connected': 'Connected',
  'shell.connectionStatus.scanning': 'Scanning...',
  'shell.connectionStatus.disconnected': 'Disconnected',
  'shell.connectionStatus.error': 'Error',
  'shell.connectionStatus.unknown': 'Unknown',
  'shell.connectionStatus.statusLabel': 'Status',
  'shell.connectionStatus.urlLabel': 'URL',
  'shell.connectionStatus.versionLabel': 'Version',
  'shell.connectionStatus.notConfigured': 'Not configured',
  'shell.connectionStatus.disconnect': 'Disconnect',
  'shell.connectionStatus.reconnect': 'Reconnect',

  'shell.degradedBanner.message':
    'Backend not found — indexed data (contracts, events, search suggestions) unavailable.',
  'shell.degradedBanner.openSetup': 'Open setup',

  'shell.switchedBanner.message':
    'Configured backend {configured} is unreachable — using {using} instead. Indexed data (contracts, events) may differ between backends.',

  'shell.scanning.title': 'Scanning for local services...',
  'shell.scanning.portsRange': 'Checking ports {first}–{last} in parallel',
  'shell.scanning.port': 'Checking port {port}',
  'shell.scanning.portsProbed': '{count} ports probed at once',
  'shell.scanning.durationHint': 'This takes at most a couple of seconds',
} as const;

export type ShellMessages = typeof shell;
