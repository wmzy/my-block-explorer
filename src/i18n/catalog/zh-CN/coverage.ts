import type { CoverageMessages } from '../en/coverage';

export const coverage: { [K in keyof CoverageMessages]: string } = {
  'coverage.label': '数据覆盖度：{level}',
  'coverage.word.live': '实时',
  'coverage.word.cachedImmutable': '已缓存（不可变）',
  'coverage.word.discovered': '发现',
  'coverage.word.sampled': '抽样',
  'coverage.word.partial': '部分',
  'coverage.word.unavailable': '不可用',
  'coverage.toggle.show': '显示数据覆盖度详情',
  'coverage.toggle.hide': '隐藏数据覆盖度详情',
  'coverage.toggle.title': '每个数据来源的覆盖度含义',
  'coverage.legendLink': '这些等级是什么意思？',

  'coverage.route.home': '最新区块、交易和 gas 追踪器均实时从链上 RPC 读取。',
  'coverage.route.blocks':
    '区块行实时从链上 RPC 读取；终结性标签来自节点提供的 safe/finalized 头（若节点支持）。',
  'coverage.route.transactions': '列表实时从链上 RPC 读取；方法名通过本地签名缓存解析。',
  'coverage.route.pending':
    '待处理池只是单个节点的快照：其他节点的条目可能不同，出现在列表中不代表会被打包。',
  'coverage.route.broadcast': '预检解码与广播本身都实时经由链上 RPC 执行，不会持久化任何数据。',
  'coverage.route.dev':
    '开发节点控制（账户、挖矿、时间、快照、重置）实时经由链上 RPC 执行；快照和模拟身份列表只记录在此浏览器中。',
  'coverage.route.contracts': '列出本浏览器已缓存的合约源代码——不是对链上已验证集合的完整枚举。',
  'coverage.route.tokens':
    '由精选列表加上此浏览器打开过的代币组成；并非完整的链上注册表，价格来自抽样。',
  'coverage.route.token':
    '概览探测为实时读取；转账、持有者和铸造/销毁来自有范围的转账扫描，可能不完整。',
  'coverage.route.charts': '日线图在客户端基于区块头和 feeHistory 抽样生成——不是全链聚合数据。',
  'coverage.route.block': '区块及其日志实时从链上 RPC 读取；后端已缓存的区块行在终局后不可变。',
  'coverage.route.transaction': '交易、回执和追踪实时从链上 RPC 读取；追踪支持取决于节点。',
  'coverage.route.address': '交易通过余额变化搜索发现；代币转账、授权和内部交易都受窗口范围限制。',
  'coverage.route.contract':
    '验证通过的源代码一旦找到即以不可变方式缓存；交互读取、模拟和追踪实时执行。',
  'coverage.route.contractEvents':
    '已解码事件仅来自你已索引的区块范围——覆盖度等于你配置的范围，而非合约的整个生命周期。',
  'coverage.route.search':
    '针对所选链实时解析；来自本地索引的命中会被标注，上游失败时以降级状态显示并提供重试。',
  'coverage.route.sql': '针对本浏览器 DuckDB 的原始只读查询——结果反映当前数据库状态，而非抽样。',
  'coverage.route.ops': '存储大小与任务计数在请求时从当前进程及其 DuckDB 读取。',
  'coverage.route.signatures':
    '选择器查询由本地缓存与 openchain 提供；未命中结果会在有限 TTL 内做负缓存。',
};
