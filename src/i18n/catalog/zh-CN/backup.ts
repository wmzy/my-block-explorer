import type { BackupMessages } from '../en/backup';

export const backup: { [K in keyof BackupMessages]: string } = {
  'backup.error.notJson': '该文件不是有效的 JSON。',
  'backup.error.notObject': '备份必须是一个 JSON 对象。',
  'backup.error.versionMissing': '缺失',
  'backup.error.versionGot': '实际为 {value}',
  'backup.error.versionUnknown': '未知值',
  'backup.error.unknownVersion':
    '不支持的备份格式版本（{found}）——本浏览器可恢复版本 {versions} 的文件。',
  'backup.error.exportedAt': 'exportedAt 必须是非空的 ISO 时间戳字符串。',
  'backup.error.labelsArray': 'labels 必须是数组。',
  'backup.error.labelRow': 'labels[{index}] 不是有效的行——应为 {fields}。',
  'backup.error.customChainsArray': 'customChains 必须是数组。',
  'backup.error.chainRow': 'customChains[{index}] 不是有效的行——应为 {fields}。',
  'backup.error.rpcConfigsArray': 'rpcConfigs 必须是数组。',
  'backup.error.rpcConfigRow': 'rpcConfigs[{index}] 不是有效的行——应为 {fields}。',
  'backup.error.rpcConfigDuplicate':
    'rpcConfigs[{index}].chainId 重复——每条链只允许一个 RPC 端点覆盖。',
  'backup.error.browserObject': 'browser 必须是对象。',
  'backup.error.watchlistArray': 'browser.watchlist 必须是数组或 null。',
  'backup.error.watchlistCap': 'browser.watchlist 超出了 {max} 条的上限。',
  'backup.error.watchlistEntry': 'browser.watchlist[{index}] 不是十六进制地址。',
  'backup.error.theme': 'browser.theme 必须是 "light"、"dark"、"system" 或 null。',
  'backup.error.locale': 'browser.locale 必须是 "en"、"zh-CN" 或 null。',
  'backup.error.ipfsGateway': 'browser.ipfsGateway 必须是非空字符串或 null。',
  'backup.error.customAbisArray': 'browser.customAbis 必须是数组。',
  'backup.error.customAbiRow': 'browser.customAbis[{index}] 必须是 {fields} 对象。',
  'backup.error.customAbiKey':
    'browser.customAbis[{index}].key 必须匹配 custom-abi:<chainId>:<小写地址>——不能恢复任意的 localStorage 键。',
  'backup.error.customAbiDuplicate': 'browser.customAbis[{index}].key 重复。',
  'backup.error.privateNotesArray': 'browser.privateNotes 必须是数组。',
  'backup.error.privateNotesRow':
    'browser.privateNotes[{index}] 必须是 {fields} 对象。',
  'backup.error.privateNotesChainId':
    'browser.privateNotes[{index}].chainId 必须是正整数。',
  'backup.error.privateNotesFields':
    'browser.privateNotes[{index}] 必须包含字符串类型的 address 和 note 字段。',
  'backup.error.privateNotesAddress':
    'browser.privateNotes[{index}].address 必须是有效地址（0x + 40 个十六进制字符；大小写混合时需符合 EIP-55 校验和）。',
  'backup.error.privateNotesNote':
    'browser.privateNotes[{index}].note 去除首尾空白后必须为 1-{max} 个字符。',
  'backup.error.privateNotesDuplicate':
    'browser.privateNotes[{index}] 与更早的同一地址备注重复。',
  'backup.error.notesArray': 'notes 必须是字符串数组。',
};
