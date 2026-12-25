// Local backup restore validation messages (W6). Shown in the Settings backup section;
// English stays byte-identical to the pre-i18n parsing errors.

export const backup = {
  'backup.error.notJson': 'The file is not valid JSON.',
  'backup.error.notObject': 'The backup must be a JSON object.',
  'backup.error.versionMissing': 'missing',
  'backup.error.versionGot': 'got {value}',
  'backup.error.versionUnknown': 'an unknown value',
  'backup.error.unknownVersion':
    'Unsupported backup format version ({found}) — this explorer restores version {versions} files.',
  'backup.error.exportedAt': 'exportedAt must be a non-empty ISO timestamp string.',
  'backup.error.labelsArray': 'labels must be an array.',
  'backup.error.labelRow':
    'labels[{index}] is not a valid row — expected {fields}.',
  'backup.error.customChainsArray': 'customChains must be an array.',
  'backup.error.chainRow':
    'customChains[{index}] is not a valid row — expected {fields}.',
  'backup.error.rpcConfigsArray': 'rpcConfigs must be an array.',
  'backup.error.rpcConfigRow':
    'rpcConfigs[{index}] is not a valid row — expected {fields}.',
  'backup.error.rpcConfigDuplicate':
    'rpcConfigs[{index}].chainId is duplicated — one RPC endpoint override per chain.',
  'backup.error.browserObject': 'browser must be an object.',
  'backup.error.watchlistArray': 'browser.watchlist must be an array or null.',
  'backup.error.watchlistCap': 'browser.watchlist exceeds the {max}-entry cap.',
  'backup.error.watchlistEntry': 'browser.watchlist[{index}] is not a hex address.',
  'backup.error.theme': 'browser.theme must be "light", "dark", "system" or null.',
  'backup.error.locale': 'browser.locale must be "en", "zh-CN" or null.',
  'backup.error.ipfsGateway': 'browser.ipfsGateway must be a non-empty string or null.',
  'backup.error.customAbisArray': 'browser.customAbis must be an array.',
  'backup.error.customAbiRow': 'browser.customAbis[{index}] must be an {fields} object.',
  'backup.error.customAbiKey':
    'browser.customAbis[{index}].key must match custom-abi:<chainId>:<lowercase address> — arbitrary localStorage keys cannot be restored.',
  'backup.error.customAbiDuplicate': 'browser.customAbis[{index}].key is duplicated.',
  'backup.error.privateNotesArray': 'browser.privateNotes must be an array.',
  'backup.error.privateNotesRow':
    'browser.privateNotes[{index}] must be a {fields} object.',
  'backup.error.privateNotesChainId':
    'browser.privateNotes[{index}].chainId must be a positive integer.',
  'backup.error.privateNotesFields':
    'browser.privateNotes[{index}] must carry string address and note fields.',
  'backup.error.privateNotesAddress':
    'browser.privateNotes[{index}].address must be a valid address (0x + 40 hex chars, correct EIP-55 checksum when mixed-case).',
  'backup.error.privateNotesNote':
    'browser.privateNotes[{index}].note must be 1-{max} characters after trimming.',
  'backup.error.privateNotesDuplicate':
    'browser.privateNotes[{index}] duplicates an earlier note for the same address.',
  'backup.error.notesArray': 'notes must be an array of strings.',
} as const;

export type BackupMessages = typeof backup;
