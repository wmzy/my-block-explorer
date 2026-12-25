import type { CommonMessages } from '../en/common';

export const common: { [K in keyof CommonMessages]: string } = {
  'common.loading': '加载中…',
  'common.retry': '重试',
  'common.noData': '未找到数据',
  'common.copy': '复制',
  'common.copied': '已复制 ✓',
  'common.copyFailed': '复制失败',
  'common.somethingWentWrong': '出错了',
  'common.unexpectedError': '发生了意外错误。',
  'common.unknownError': '未知错误',
  'common.tryAgain': '重试',
  'common.backToChain': '返回 {chain}',
  'common.chainPageInfo': '{chain} • 链 ID：{id}',
};
