import type { ChainResetMessages } from '../en/chainReset';

export const chainReset: { [K in keyof ChainResetMessages]: string } = {
  'chainReset.lead': '这条链看起来被重置了——缓存的合约数据可能已过期。',
  'chainReset.headMoved':
    '链头回退了（区块 {stored} → {current}），通常说明节点被重置过（anvil/hardhat）。',
  'chainReset.detail':
    '此链缓存的合约源代码、存储布局和浏览缓存行是在重置前捕获的，可能描述一条已不存在的链。清理会删除此链的这些条目；它们将按需重新获取。已索引的事件数据会被保留。',
  'chainReset.clear': '清理缓存数据',
  'chainReset.dismiss': '忽略',
  'chainReset.clearedNote':
    '已清理此链的 {sources} {sourceUnit}、{layouts} {layoutUnit}和 {rows} {rowUnit}——它们将按需重新获取。',
  'chainReset.unit.source.one': '个合约源代码',
  'chainReset.unit.source.other': '个合约源代码',
  'chainReset.unit.layout.one': '个存储布局',
  'chainReset.unit.layout.other': '个存储布局',
  'chainReset.unit.row.one': '条浏览缓存行',
  'chainReset.unit.row.other': '条浏览缓存行',
  'chainReset.toastCleared':
    '已清理 {sources} {sourceUnit}、{layouts} {layoutUnit}和 {rows} {rowUnit}——它们将按需重新获取。',
  'chainReset.unit.cachedSource.one': '个已缓存的合约源代码',
  'chainReset.unit.cachedSource.other': '个已缓存的合约源代码',
  'chainReset.toastIndexed':
    '索引侧已清理：{events} {eventUnit}，横跨 {ranges} {rangeUnit}，另有 {scans} {scanUnit}。',
  'chainReset.toastJoin': '{first}{second}',
  'chainReset.unit.eventRow.one': '条事件行',
  'chainReset.unit.eventRow.other': '条事件行',
  'chainReset.unit.range.one': '个范围',
  'chainReset.unit.range.other': '个范围',
  'chainReset.unit.scan.one': '个深度扫描任务',
  'chainReset.unit.scan.other': '个深度扫描任务',
  'chainReset.clearError': '无法清理缓存数据——浏览器后端 API 不可达或返回了错误。',
};
