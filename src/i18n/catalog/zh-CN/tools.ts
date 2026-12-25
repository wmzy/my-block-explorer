import type { ToolsMessages } from '../en/tools';

export const tools: { [K in keyof ToolsMessages]: string } = {
  'tools.pageTitle': '工具',
  'tools.pageInfo':
    '本浏览器中的所有工具都在这一页。链相关工具会跟随你正在浏览的链；管理员工具带有标记。',
  'tools.paletteHint':
    '习惯用键盘？在任意位置按 Ctrl/Cmd+K 打开命令面板——下方的卡片是完整列表，也是触屏友好的入口。',
  'tools.noChainRemembered':
    '尚未记住任何链——请先打开任意链页面，然后此卡片会链接到那里。',
  'tools.scopeNote': '{chain} · 已记住的链',
  'tools.chainFallback': '链 {id}',
  'tools.adminBadge': '管理员',
  'tools.open': '打开 →',
  'tools.openAria': '打开 {title}',
  'tools.inPageNote': '无独立页面——请参见上方描述了解其位置。',

  'tools.card.blocks.title': '区块',
  'tools.card.blocks.description': '最近的区块，带最终性标签与详情。',
  'tools.card.transactions.title': '交易',
  'tools.card.transactions.description': '最新交易及已解码的方法名。',
  'tools.card.pending.title': '待处理',
  'tools.card.pending.description':
    '节点自己的待处理池（txpool）——实时 RPC；当节点将其保持私有时，会如实显示不支持状态。',
  'tools.card.broadcast.title': '广播',
  'tools.card.broadcast.description':
    '通过本浏览器为此链使用的 RPC 发布本地签名的原始交易，并带有预检解码。',
  'tools.card.contracts.title': '合约',
  'tools.card.contracts.description':
    '本浏览器已缓存的合约目录——已验证源代码、存储布局、事件索引。',
  'tools.card.tokens.title': '代币',
  'tools.card.tokens.description':
    '已知代币加上在本浏览器中打开过的代币，在 DefiLlama 能解析时显示价格。',
  'tools.card.charts.title': '图表',
  'tools.card.charts.description':
    '在客户端从 RPC 抽样得到的每日图表——页面会自行标注抽样依据。',
  'tools.card.watchlist.title': '自选',
  'tools.card.watchlist.description':
    '已保存的地址，带实时活动与可选 webhook 推送——即链主页上的自选区。',
  'tools.card.search.title': '搜索',
  'tools.card.search.description':
    '通过后端索引进行跨链搜索：地址、区块、交易、代币。',
  'tools.card.signatures.title': '签名',
  'tools.card.signatures.description': '解析函数选择器与事件 topic0 哈希（基于 openchain 的查询）。',
  'tools.card.coverage.title': '覆盖度说明',
  'tools.card.coverage.description':
    '解释每个页面上的“实时 / 已缓存（不可变）/ 发现 / 抽样”标签各代表什么。',
  'tools.card.help.title': '帮助',
  'tools.card.help.description':
    '本浏览器如何工作及其数据的含义——快速上手、导航与快捷键、地址、合约、代币、存储、RPC 设置、术语表和常见问题。',
  'tools.card.sql.title': 'SQL 控制台',
  'tools.card.sql.description':
    '针对本浏览器主 DuckDB（所有链的已索引行）的只读、需管理员的查询。不限定于某条链。',
  'tools.card.ops.title': '运维',
  'tools.card.ops.description':
    '运维仪表盘：存储大小、索引/监听/深度扫描状态、速率限制和备份指引。可选启用的管理员层级。',
  'tools.card.backup.title': '备份与恢复',
  'tools.card.backup.description':
    '位于设置弹窗中——点击顶栏的 ⚙️ RPC 按钮；备份与恢复是其中的一个标签页。它不是一个独立页面。',
};
