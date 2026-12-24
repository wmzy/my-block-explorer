// 设置弹窗（RpcConfig.tsx）：RPC 节点状态、推荐与自定义节点表单、管理员令牌、IPFS 网关、备份与恢复。
// 语言区文案在 settings.*。技术标识（RPC、ABI、IPFS、ADMIN_TOKEN、URL、CLI 命令）保持不译。
import type { RpcConfigMessages } from '../en/rpcConfig';

export const rpcConfig: { [K in keyof RpcConfigMessages]: string } = {
  'rpcConfig.title': '{chainName} RPC 配置',
  'rpcConfig.coverageLegendLink': '覆盖度等级说明',
  'rpcConfig.action.cancel': '取消',

  'rpcConfig.status.heading': '当前状态',
  'rpcConfig.status.usingCustom': '✅ 正在使用自定义 RPC 节点',
  'rpcConfig.status.usingDefault': '🔄 正在使用默认 RPC 节点',
  'rpcConfig.status.eventRange': '📊 事件查询范围：{count} 个区块',
  'rpcConfig.status.revert': '恢复为默认节点',
  'rpcConfig.status.confirmRemove': '确定要移除自定义 RPC 配置吗？移除后将恢复使用默认节点。',
  'rpcConfig.status.toastReverted': '已恢复为默认 RPC 节点。',
  'rpcConfig.status.toastRemoveFailed': '移除配置失败。',

  'rpcConfig.recommended.heading': '推荐节点',
  'rpcConfig.recommended.description': '选择可信的 RPC 提供商，获得更好的速度和稳定性',

  'rpcConfig.custom.heading': '自定义节点',
  'rpcConfig.custom.description': '如果你有私有 RPC 节点，或使用其他提供商的节点',
  'rpcConfig.custom.add': '添加自定义 RPC',
  'rpcConfig.custom.globalEffectHint':
    '保存的 RPC 配置对此后端的所有用户生效，而不只是当前浏览器。',
  'rpcConfig.custom.formHeading': '添加自定义 RPC 节点',
  'rpcConfig.custom.nameLabel': '节点名称',
  'rpcConfig.custom.namePlaceholder': '例如：我的私有节点',
  'rpcConfig.custom.urlLabel': 'RPC URL',
  'rpcConfig.custom.urlPlaceholder': 'https://your-rpc-endpoint.com',
  'rpcConfig.custom.maxRangeLabel': '最大事件查询范围（可选）',
  'rpcConfig.custom.maxRangePlaceholder': '例如 5000（留空则自动检测）',
  'rpcConfig.custom.maxRangeHint':
    '每次事件查询的最大区块范围。取值越小越稳定；取值越大速度越快，但可能超时。',
  'rpcConfig.custom.submit': '测试并保存',
  'rpcConfig.custom.submitting': '测试并保存中…',
  'rpcConfig.custom.toastTestFailed':
    'RPC 测试失败：{error}\n\n建议使用以下命令验证 RPC：\ncast chain-id --rpc-url {url}\ncast block-number --rpc-url {url}',
  'rpcConfig.custom.toastChainMismatch':
    '链 ID 不匹配！\n期望：{expected}\n实际：{actual}\n\n请确认该 RPC URL 对应正确的链。',
  'rpcConfig.custom.confirmNoHistory':
    '警告：此 RPC 节点不支持查询历史区块数据，可能影响合约创建信息等功能。\n\n仍要继续保存吗？',
  'rpcConfig.custom.confirmLargeRange':
    '事件查询范围设为 {count} 个区块，可能导致查询超时。\n\n建议设置为 5000 以下。仍要继续吗？',
  'rpcConfig.custom.toastSaved': 'RPC 配置保存成功！',
  'rpcConfig.custom.toastSaveFailed': '保存配置失败。请检查网络连接。',

  'rpcConfig.test.success': '✅ {state}（延迟：{latency} ms）',
  'rpcConfig.test.successState': '连接成功',
  'rpcConfig.test.failed': '连接失败',
  'rpcConfig.test.chainId': '🔗 链 ID：{id} {mark}',
  'rpcConfig.test.history': '📚 历史数据：{status}',
  'rpcConfig.test.historySupported': '✅ 支持',
  'rpcConfig.test.historyUnsupported': '❌ 不支持',
  'rpcConfig.test.recommendedRange': '📊 建议的事件查询范围：{count} 个区块',
  'rpcConfig.test.verifyCommands':
    '验证命令：{br}cast chain-id --rpc-url {url}{br}cast block-number --rpc-url {url}',

  'rpcConfig.adminToken.heading': '管理员令牌',
  'rpcConfig.adminToken.forbiddenNotice':
    '保存需要管理员令牌——服务器已配置 ADMIN_TOKEN，但此浏览器的令牌缺失或错误。请在下方输入，然后重试保存。',
  'rpcConfig.adminToken.label': '管理员令牌（保存在此浏览器）',
  'rpcConfig.adminToken.placeholder': '必须与服务器的 ADMIN_TOKEN 一致',
  'rpcConfig.adminToken.save': '保存',
  'rpcConfig.adminToken.clear': '清除',
  'rpcConfig.adminToken.toastSaved': '管理员令牌已保存并通过验证。',
  'rpcConfig.adminToken.toastRejected':
    '令牌已保存，但服务器拒绝了它——令牌有误，或服务器未配置 ADMIN_TOKEN。',
  'rpcConfig.adminToken.toastVerifyFailed': '管理员令牌已保存，但验证失败。',
  'rpcConfig.adminToken.toastCleared': '管理员令牌已清除。',

  'rpcConfig.ipfs.heading': 'IPFS 网关',
  'rpcConfig.ipfs.description':
    '用于把 {scheme} 形式的 NFT 元数据和图片 URI 改写为浏览器可访问的 https URL 的网关。仅保存在此浏览器。',
  'rpcConfig.ipfs.label': 'IPFS 网关（保存在此浏览器）',
  'rpcConfig.ipfs.save': '保存网关',
  'rpcConfig.ipfs.reset': '恢复默认',
  'rpcConfig.ipfs.toastSaved': 'IPFS 网关已保存。',
  'rpcConfig.ipfs.toastReset': 'IPFS 网关已重置为 {gateway}。',

  'rpcConfig.backup.heading': '备份与恢复',
  'rpcConfig.backup.description':
    '将你的地址标签、自定义链和此浏览器的偏好设置（监听列表、主题、语言、IPFS 网关、自定义 ABI）导出为一个 JSON 文件，并可在此处或另一台机器上恢复。',
  'rpcConfig.backup.export': '导出备份',
  'rpcConfig.backup.exporting': '导出中…',
  'rpcConfig.backup.restoreFromFile': '从文件恢复…',
  'rpcConfig.backup.fileNotAccepted': '备份文件未被接受',
  'rpcConfig.backup.messageFileUnreadable': '无法读取该文件。',
  'rpcConfig.backup.messageRestoreFailed': '恢复失败。',
  'rpcConfig.backup.toastExported': '备份已导出到 explorer-backup.json。',
  'rpcConfig.backup.toastExportedWithNotes': '备份已导出——附带说明：\n{notes}',
  'rpcConfig.backup.toastExportFailed': '备份导出失败。',
  'rpcConfig.backup.restoreTitle': '恢复此备份？',
  'rpcConfig.backup.planLabels': '{count} 个地址标签将保存到后端',
  'rpcConfig.backup.planChains': '{count} 条自定义链将重新注册（每个 RPC 都会在服务端探测）',
  'rpcConfig.backup.planRpc': '{count} 项 RPC 端点覆盖将被保存',
  'rpcConfig.backup.planStorage': '{count} 个浏览器偏好键将被写入',
  'rpcConfig.backup.planStorageOverwrites': '{plan}（其中 {overwrites} 项将覆盖当前值）',
  'rpcConfig.backup.nothingToChange': '无需更改——此浏览器已与备份一致。',
  'rpcConfig.backup.restoring': '恢复中…',
  'rpcConfig.backup.restoreNow': '立即恢复',
  'rpcConfig.backup.summaryTitle': '恢复摘要',
  'rpcConfig.backup.reportStorage': '浏览器偏好：已写入 {written} 项',
  'rpcConfig.backup.reportStorageWithFailures': '浏览器偏好：已写入 {written} 项，{failed} 项失败',
  'rpcConfig.backup.reportStorageWithReload': '{summary} — 重新加载页面后生效',
  'rpcConfig.backup.reportLabels': '标签：共 {attempted} 项，已恢复 {restored} 项',
  'rpcConfig.backup.reportLabelsAdminDenied':
    '⚠️ 需要管理员令牌——标签未恢复。请在“管理员令牌”下保存令牌，然后重新恢复。',
  'rpcConfig.backup.reportLegacyWatchlist.one':
    '⚠️ 已跳过 {count} 条旧版浏览器监听列表条目——旧列表未记录链 ID；请在“监听列表”面板中重新添加。',
  'rpcConfig.backup.reportLegacyWatchlist.other':
    '⚠️ 已跳过 {count} 条旧版浏览器监听列表条目——旧列表未记录链 ID；请在“监听列表”面板中重新添加。',
  'rpcConfig.backup.reportChains': '自定义链：共 {attempted} 条，已注册 {registered} 条',
  'rpcConfig.backup.reportChainsAdminDenied': '⚠️ 需要管理员令牌——自定义链未注册。',
  'rpcConfig.backup.reportRpc': 'RPC 端点：共 {attempted} 项，已保存 {restored} 项',
  'rpcConfig.backup.reportRpcAdminDenied': '⚠️ 需要管理员令牌——RPC 端点覆盖未保存。',
};
