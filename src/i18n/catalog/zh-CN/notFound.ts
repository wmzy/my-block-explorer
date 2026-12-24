import type { NotFoundMessages } from '../en/notFound';

export const notFound: { [K in keyof NotFoundMessages]: string } = {
  'notFound.title': '页面未找到',
  'notFound.description': '抱歉，你要找的页面不存在。链接可能有误，或页面已被移动。',
  'notFound.goHome': '返回首页',
  'notFound.search': '搜索',
};
