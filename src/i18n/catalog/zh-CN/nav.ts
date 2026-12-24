import type { NavMessages } from '../en/nav';

export const nav: { [K in keyof NavMessages]: string } = {
  'nav.blocks': '区块',
  'nav.transactions': '交易',
  'nav.pending': '待处理',
  'nav.broadcast': '广播',
  'nav.dev': '开发',
  'nav.contracts': '合约',
  'nav.tokens': '代币',
  'nav.charts': '图表',
  'nav.tools': '工具',
  'nav.help': '帮助',
  'nav.sql': 'SQL',
  'nav.sqlAria': 'SQL 控制台（管理员）',
  'nav.ops': '运维',
  'nav.opsAria': '运维概览（管理员）',
};
