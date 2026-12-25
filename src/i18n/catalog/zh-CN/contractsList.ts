import type { ContractsListMessages } from '../en/contractsList';

export const contractsList: { [K in keyof ContractsListMessages]: string } = {
  'contractsList.title': '合约',
  'contractsList.filter.placeholder': '按名称或地址前缀筛选...',
  'contractsList.sourceNote': '本浏览器中已缓存的合约源代码——打开合约页面可缓存更多。',
  'contractsList.coverage.failed':
    '合约目录：本次渲染的后端读取失败——不显示已缓存合约列表，也不对其作任何断言。',
  'contractsList.coverage.cached':
    '列出本浏览器已缓存的合约源代码——并非对链上已验证集合的枚举。',
  'contractsList.error.fetch': '获取合约失败',
  'contractsList.empty.noMatch': '没有与“{q}”匹配的已缓存合约',
  'contractsList.empty.page': '此页没有已缓存的合约——请返回上一页',
  'contractsList.empty.none': '尚无已缓存的合约——打开合约页面即可缓存其源代码',
  'contractsList.col.name': '名称',
  'contractsList.col.address': '地址',
  'contractsList.col.verification': '验证',
  'contractsList.col.cached': '缓存时间',
  'contractsList.verified': '已验证',
  'contractsList.unverified': '未验证',
  'contractsList.pageInfo': '第 {page} 页 • 共 {total} 个已缓存合约',
};
