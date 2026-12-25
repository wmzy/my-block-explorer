import type { MetaMessages } from '../en/meta';

export const meta: { [K in keyof MetaMessages]: string } = {
  'meta.searchWithChain': '搜索 · {chain}',
  'meta.searchNoChain': '搜索 · 浏览器',
  'meta.dataCoverage': '数据覆盖度 — {app}',
  'meta.tools': '工具 — {app}',
  'meta.help': '帮助 — {app}',
  'meta.helpTopic': '{topic} — {app}',

  'meta.chainHome': '{chain} 浏览器',
  'meta.chainBlocks': '{chain} 区块',
  'meta.chainTransactions': '{chain} 交易',
  'meta.chainPending': '待处理交易 · {chain}',
  'meta.chainContracts': '{chain} 合约',
  'meta.chainCharts': '{chain} 图表',
  'meta.block': '区块 #{n} · {chain}',
  'meta.tx': '交易 {hash} · {chain}',
  'meta.address': '地址 {hash} · {chain}',
  'meta.token': '代币 {hash} · {chain}',
  'meta.contract': '合约 {hash} · {chain}',
  'meta.chainFallback': '该链',

  'meta.desc.fallback':
    '一款面向以太坊及兼容网络的现代区块链浏览器——区块、交易、地址和合约。',
  'meta.desc.searchChain': '在 {chain} 上搜索区块、交易、地址和合约。',
  'meta.desc.searchAll': '跨链搜索区块、交易、地址和合约。',
  'meta.desc.coverage':
    '说明本浏览器中数据覆盖度等级——实时、已缓存、发现、抽样、部分和不可用——的含义，以及为什么这里的数据可能不同于完整索引器浏览器。',
  'meta.desc.tools':
    '本浏览器提供的全部工具集中在一页——链页面、搜索、签名、SQL 控制台、运维仪表盘，以及备份与恢复的位置。',
  'meta.desc.chainHome': '探索 {chain}：最新区块、交易、gas 和链统计。',
  'meta.desc.blocks': '浏览 {chain} 上的最新区块。',
  'meta.desc.transactions': '浏览 {chain} 上的最新交易。',
  'meta.desc.pending': '查看 {chain} 上此节点交易池中的待处理（未确认）交易。',
  'meta.desc.contracts': '浏览本浏览器在 {chain} 上缓存的合约。',
  'meta.desc.charts':
    '{chain} 的每日链图表——每日区块数、出块时间、gas 使用量和 gas 价格（从 RPC 抽样）。',
  'meta.desc.block': '查看 {chain} 上的区块 #{n}——交易、gas 用量等。',
  'meta.desc.tx': '查看 {chain} 上的交易 {hash}——区块、gas、状态和解码调用。',
  'meta.desc.address': '查看 {chain} 上的地址 {hash}——余额、nonce、交易和代币持仓。',
  'meta.desc.token': '查看 {chain} 上的代币 {hash}——概览、转账、持有者和铸烧总量。',
  'meta.desc.contract': '查看 {chain} 上的合约 {hash}——源代码、ABI、事件和交互。',
};
