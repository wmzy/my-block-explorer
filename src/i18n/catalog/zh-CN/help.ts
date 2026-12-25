import type { HelpMessages } from '../en/help';

export const help: { [K in keyof HelpMessages]: string } = {
  'help.indexTitle': '帮助',
  'help.indexSubtitle': '本浏览器如何工作、数据的含义，以及如何充分利用它。',

  'help.topics.title': '主题',
  'help.topics.intro':
    '每个主题都是独立页面，因此可以单独链接到某个具体答案。请从与你带来的问题匹配的主题开始。',
  'help.topics.read': '阅读 →',

  'help.shortcuts.title': '键盘快捷键',
  'help.shortcuts.note':
    '命令面板在窄屏上隐藏。{tools} 以可点击的卡片列出相同的目的地。',
  'help.shortcuts.toolsLink': '工具页',

  'help.glossary.title': '术语表',
  'help.faq.title': '常见问题',

  'help.elsewhere.title': '两篇位于别处的说明',
  'help.elsewhere.coverageTitle': '数据覆盖度',
  'help.elsewhere.coverage':
    '{title}——说明每个覆盖度徽章等级的含义，以及为什么这里的数字可能比完整索引器更小。',
  'help.elsewhere.toolsTitle': '工具',
  'help.elsewhere.tools':
    '{title}——所有工具集中在一页：链页面、搜索、签名、SQL 控制台、运维以及备份与恢复。',
  'help.elsewhere.docs':
    '完整文档（安装、配置、API 参考、部署）位于仓库的 {docs} 目录中，README 中有链接。',

  'help.page.where': '在哪里找到它：',
  'help.page.symptoms': '症状原文',
  'help.page.otherTopics': '其他主题',
  'help.page.allTopics': '← 所有帮助主题',
};
