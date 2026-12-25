import type { ChartsMessages } from '../en/charts';

export const charts: { [K in keyof ChartsMessages]: string } = {
  'charts.title': '{chain} 图表',
  'charts.chainInfo': '链 ID：{id}',
  'charts.samplingNote':
    '由区块头、eth_feeHistory 窗口以及抽样的 eth_getBlockTransactionCount 探测得出，全部从本链的 RPC 实时获取——属于抽样估计，并非索引器的全链聚合。',

  'charts.card.charts': '图表',
  'charts.card.blocksPerDay': '每日区块数',
  'charts.card.blockTime': '平均出块时间',
  'charts.card.gasUsed': '已用 gas（抽样）',
  'charts.card.gasPrices': 'gas 价格（日均）',
  'charts.card.txPerDay': '每日交易数（抽样）',

  'charts.unavailable.unsupportedChain': '图表不可用——无法连接到此链。',
  'charts.unavailable.rpcError': '图表不可用——RPC 未响应区块探测。',
  'charts.unavailable.methodNotSupported':
    '图表不可用——此 RPC 未实现序列所需的区块方法。',
  'charts.unavailable.insufficientHistory':
    '图表不可用——此链目前尚无法解析出完整一天的区块数据。',

  'charts.gas.unavailable.rpcCap':
    '费用历史不可用——即使取最小窗口，此 RPC 也拒绝返回费用历史。',
  'charts.gas.unavailable.methodNotSupported':
    '费用历史不可用——此端点未实现 eth_feeHistory。',
  'charts.gas.unavailable.preEip1559':
    '费用历史不可用——未返回 EIP-1559 基础费用数据（EIP-1559 之前的链）。',
  'charts.gas.unavailable.rpcError': '费用历史不可用——费用历史请求失败。',

  'charts.tx.unavailable.methodNotSupported':
    '交易计数不可用——此端点未实现 eth_getBlockTransactionCount。',
  'charts.tx.unavailable.rpcError':
    '交易计数不可用——响应的抽样区块太少，无法外推任何一天。',

  'charts.label.blocksPerDay': '日边界处的区块编号——由区块时间戳推导',
  'charts.label.blockTime': '日边界区块编号——由区块时间戳推导',
  'charts.label.gasUsed': '抽样：每个日边界取一个区块',

  'charts.gas.source': '日均值 · {coverage}',
  'charts.gas.chartAria': '每日平均基础费用与优先费用',
  'charts.gas.legendBase': '基础费用（平均）',
  'charts.gas.legendPriority': '优先费用（第 25 百分位奖励，平均）',
  'charts.gas.legendPriorityAbsent': '此 RPC 未返回优先费用',
  'charts.gas.summaryBaseOnly': '基础费用均值 {base}',
  'charts.gas.summaryWithPriority': '基础费用均值 {base} · 优先费用均值 {priority} gwei',
  'charts.gas.partialDays':
    '{total} 天中有 {partial} 天仅覆盖了其区块跨度的一部分（RPC 窗口限制）——部分天按实际返回的区块求均值。',
  'charts.gas.burntFeesNote':
    '没有完整索引就无法得到每日销毁费用总额——它需要每个区块的基础费用 × 已用 gas，而非这些抽样。',
  'charts.gas.coverageLabel':
    'fee 窗口覆盖 {expected} 个图表区块中的 {covered} 个 · #{first}–#{last}',
  'charts.gas.coverageLabelPct':
    'fee 窗口覆盖 {expected} 个图表区块中的 {covered} 个（{pct}%）· #{first}–#{last}',

  'charts.tx.chartAria': '由抽样区块外推的每日交易数',
  'charts.tx.samplingLabel': '按每天 {samples} 个抽样区块外推——是计数，并非索引器的事实',
  'charts.tx.summaryAvg': '均值 {count} 笔/天（估计）',
  'charts.tx.thinDays':
    '{total} 天中有 {thin} 天基于少于 {samples} 个抽样区块（RPC 缺口）——由实际响应的区块外推。',

  'charts.daysNote.one':
    '显示 {count} 个完整天——此链可解析的历史不足 {window} 天窗口。',
  'charts.daysNote.other':
    '显示 {count} 个完整天——此链可解析的历史不足 {window} 天窗口。',

  'charts.blocks.chartAria': '每日出块数',
  'charts.blocks.summaryAvg': '均值 {count} 块/天',

  'charts.blockTime.chartAria': '每日平均出块时间',
  'charts.blockTime.tick': '{value} 秒',
  'charts.blockTime.summaryAvg': '均值 {value} 秒/块',

  'charts.gasUsed.chartAria': '日边界区块的已用 gas',
  'charts.gasUsed.summaryAvg': '抽样均值 {count} gas/块',
};
