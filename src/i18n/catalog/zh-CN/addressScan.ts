import type { AddressScanMessages } from '../en/addressScan';

export const addressScan: { [K in keyof AddressScanMessages]: string } = {
  'addressScan.title': '深度扫描',
  'addressScan.intro':
    '深度扫描从一个起始区块开始遍历链并验证余额检查点——对于以创世区块为起点的遍历，它会把此地址的覆盖度从“发现”升级为“完整”。',
  'addressScan.checking': '正在检查深度扫描任务…',
  'addressScan.statusUnavailable': '深度扫描状态暂时不可用——{message}',

  'addressScan.startBlockLabel': '深度扫描起始区块',
  'addressScan.startBlockPlaceholder': '起始区块（默认：0——最早）',
  'addressScan.start': '开始深度扫描',
  'addressScan.includeTraces': '记录内部交易（较慢——会对遍历停留的每个区块进行追踪）',
  'addressScan.startBlockInvalid': '起始区块必须是非负整数。',
  'addressScan.conflictNote': '重启会替换任务的边界，并重置此地址的全部进度和已发现的结果。',
  'addressScan.forceRestart': '重启深度扫描（重置进度）',

  'addressScan.hint.nonGenesis':
    '非创世起始的扫描永远无法声称覆盖度完整——起始区块之前的活动仍然无法验证。',
  'addressScan.hint.traces':
    '“记录内部交易”只捕获此地址发生变化的区块中的内部调用——未扫描区块中无关交易里的内部调用不会被记录。',
  'addressScan.hint.archiveRpc':
    '需要支持归档的 RPC：公共非归档节点会拒绝遍历所依赖的历史余额读取。',
  'addressScan.hint.backendLifetime': '遍历仅在浏览器后端（本地进程）运行时进行；重启期间会暂停，之后会继续。',

  'addressScan.status.pending': '待处理——后端已接收任务；遍历即将开始',
  'addressScan.status.running': '运行中——正在向前遍历并验证余额检查点',
  'addressScan.status.paused': '已暂停——进度保存在服务器上；点击“继续”以接着进行',
  'addressScan.status.error': '已出错——遍历已停止；见下方消息',
  'addressScan.status.complete': '已完成——遍历已到达结束边界',

  'addressScan.progress': '已遍历 {walked} / {total} 个区块（{percent}%）——当前游标位于区块 {cursor}',
  'addressScan.txsFound': '已发现交易：{count}',
  'addressScan.tracesRecorded': '已记录内部交易：{count}',
  'addressScan.tracesUnavailable': '此 RPC 不支持追踪——遍历已在没有追踪的情况下继续',
  'addressScan.etaUnknown': '剩余时间：尚无可靠估算（需要实测的遍历速率）',
  'addressScan.eta': '预计剩余 ~{duration}（基于抽样速率 {rate} 区块/秒）',

  'addressScan.pause': '暂停',
  'addressScan.resume': '继续',
  'addressScan.catchup': '追平至最新',
  'addressScan.delete': '删除任务',
  'addressScan.deleteTitle': '删除该扫描任务及其持久化的结果（合并后的交易列表将失去这些结果）。',
  'addressScan.catchingUp': '正在追平…',
  'addressScan.alreadyAtChainHead': '已在链头',

  'addressScan.completeLine':
    '深度扫描已完成——从创世区块（0）到区块 {toBlock} 的每个区块都已被遍历并验证。此地址在此列表之外不存在其它外部交易：这是本产品唯一可证明的“完整”覆盖度……截至区块 {toBlock}。',
  'addressScan.finishedPartial':
    '遍历已完成（区块 {fromBlock}–{toBlock}），但覆盖度仍为“发现”——非创世起始无法证明区块 {fromBlock} 之前没有任何活动。',

  'addressScan.startFailed': '启动深度扫描失败。',
  'addressScan.catchupFailed': '追平深度扫描失败。',
  'addressScan.pauseFailed': '暂停深度扫描失败。',
  'addressScan.resumeFailed': '继续深度扫描失败。',
  'addressScan.deleteFailed': '删除深度扫描失败。',

  'addressScan.source.checking': '正在检查索引源…',
  'addressScan.source.settingsUnavailable': '索引源设置不可用',
  'addressScan.source.historyHeuristic': '历史来源：RPC 启发式扫描',
  'addressScan.source.configuredByEnv': '索引源：{host}（由服务器上的 INDEXER_TX_APIS 设置）',
  'addressScan.source.configuredExternal': '索引源：{host}（外部索引源）',
  'addressScan.source.remove': '移除',
  'addressScan.source.change': '更改',
  'addressScan.source.add': '添加索引源',
  'addressScan.source.testing': '正在测试端点…',
  'addressScan.source.removing': '正在移除…',
  'addressScan.source.noSuggestions': '此链没有内置建议——请在下方输入兼容 Etherscan 的端点 URL。',
  'addressScan.source.catalogConsent': '地址页加载历史时，此链上的地址将被发送到 {host}。',
  'addressScan.source.enable': '启用',
  'addressScan.source.urlLabel': '自定义兼容 Etherscan 的端点 URL',
  'addressScan.source.customConsent': '地址页加载历史时，此链上的地址将被发送到该主机。',
  'addressScan.source.testAndEnable': '测试并启用',
  'addressScan.source.unknownError': '未知错误',
};
