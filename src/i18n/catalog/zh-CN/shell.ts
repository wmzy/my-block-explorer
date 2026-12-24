import type { ShellMessages } from '../en/shell';

export const shell: { [K in keyof ShellMessages]: string } = {
  'shell.topNavigation.commandPaletteTrigger': '命令面板（{shortcut}）',

  'shell.chainSelector.unnamedChain': '链 {id}',
  'shell.chainSelector.testnetBadge': '测试网',
  'shell.chainSelector.meta': 'ID：{id} • {symbol}',
  'shell.chainSelector.searchPlaceholder': '搜索链名称、ID 或符号…',
  'shell.chainSelector.foundHint': '找到 {count} 条链',
  'shell.chainSelector.keyboardHint': '↑↓ 高亮 · Enter 选择',
  'shell.chainSelector.listboxLabel': '链列表',
  'shell.chainSelector.empty': '未找到匹配的链',
  'shell.chainSelector.addViaRpc': '+ 通过 RPC 添加链',
  'shell.chainSelector.backToList': '← 返回链列表',

  'shell.themeToggle.label': '主题：{mode}。切换到{next}',
  'shell.themeMode.light': '浅色',
  'shell.themeMode.dark': '深色',
  'shell.themeMode.system': '跟随系统',

  'shell.backendChip.withVersion': '后端 {url}（v{version}）',
  'shell.backendChip.versionUnknown': '后端 {url} - 版本未知',
  'shell.backendChip.offline': '后端离线 - 版本未知',

  'shell.addChain.rpcUrlPlaceholder': 'RPC URL（http://127.0.0.1:8545）',
  'shell.addChain.rpcUrlLabel': 'RPC URL',
  'shell.addChain.namePlaceholder': '名称（可选）',
  'shell.addChain.nameLabel': '链名称',
  'shell.addChain.symbolPlaceholder': '符号',
  'shell.addChain.symbolLabel': '原生代币符号',
  'shell.addChain.decimalsPlaceholder': '小数位数',
  'shell.addChain.decimalsLabel': '原生代币小数位数',
  'shell.addChain.submit': '添加链',
  'shell.addChain.probing': '正在探测 RPC…',
  'shell.addChain.expectedHint': '此页面面向链 {id}——实际注册的是 RPC 所报告的网络。',
  'shell.addChain.error.rpcUrlRequired': '请输入该链的 RPC URL（http 或 https）。',
  'shell.addChain.error.decimalsWhole': '小数位数必须是整数（通常为 18）。',
  'shell.addChain.error.adminToken':
    '此服务器要求提供管理员令牌才能注册链——请在 ⚙ RPC 面板中设置后重试。',
  'shell.addChain.error.failed': '添加链失败。',

  'shell.connectionStatus.connected': '已连接',
  'shell.connectionStatus.scanning': '正在扫描…',
  'shell.connectionStatus.disconnected': '已断开',
  'shell.connectionStatus.error': '错误',
  'shell.connectionStatus.unknown': '未知',
  'shell.connectionStatus.statusLabel': '状态',
  'shell.connectionStatus.urlLabel': 'URL',
  'shell.connectionStatus.versionLabel': '版本',
  'shell.connectionStatus.notConfigured': '未配置',
  'shell.connectionStatus.disconnect': '断开连接',
  'shell.connectionStatus.reconnect': '重新连接',

  'shell.degradedBanner.message': '未找到后端——索引数据（合约、事件、搜索建议）不可用。',
  'shell.degradedBanner.openSetup': '打开设置',

  'shell.switchedBanner.message':
    '配置的后端 {configured} 无法访问——正在改用 {using}。不同后端之间的索引数据（合约、事件）可能有所不同。',

  'shell.scanning.title': '正在扫描本地服务…',
  'shell.scanning.portsRange': '正在并行检查端口 {first}–{last}',
  'shell.scanning.port': '正在检查端口 {port}',
  'shell.scanning.portsProbed': '同时探测 {count} 个端口',
  'shell.scanning.durationHint': '最多只需几秒钟',
};
