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

  'coverage.legend.title': '数据覆盖度',
  'coverage.legend.subtitle': '本浏览器上的覆盖度徽章含义',
  'coverage.legend.sixLevels': '六个等级',
  'coverage.legend.intro':
    '每个数据页面都带有一个小徽章，概括其数字是如何得到的。徽章取该页面所有数据来源中最差的等级，因此页面看起来永远不会好于其最弱的数据来源。',
  'coverage.legend.examplePrefix': '示例：{example}',
  'coverage.legend.definition.live': '在打开页面时从节点读取。',
  'coverage.legend.example.live':
    '地址页面上的余额和 nonce 来自实时 RPC 调用，因此它们与链头一致，而非来自索引。',
  'coverage.legend.definition.cachedImmutable':
    '存入本浏览器的数据库，因为它在写入后不会改变。',
  'coverage.legend.example.cachedImmutable':
    '已验证的合约源代码与 ABI：一旦验证通过，字节就是永久的，因此存储的副本具有权威性。',
  'coverage.legend.definition.discovered':
    '通过扫描发现，因此列表仅在实际遍历的范围内完整。',
  'coverage.legend.example.discovered':
    '地址页面上的代币持仓来自对转账事件的窗口化扫描；窗口之外的转账不计入。',
  'coverage.legend.definition.sampled':
    '按间隔采样而非逐点测量，因此样本之间的数值是近似值。',
  'coverage.legend.example.sampled':
    '日线图按时间抽样区块头；图上的一天是根据样本计算的，而非来自每个区块。',
  'coverage.legend.definition.partial':
    '预期数据部分存在、部分缺失，通常是因为扫描被上限截断或仍在运行。',
  'coverage.legend.example.partial':
    '当本浏览器仍在向链头遍历区块时，地址的交易历史是部分的。',
  'coverage.legend.definition.unavailable':
    '完全无法读取该来源——端点未暴露它，或请求失败。',
  'coverage.legend.example.unavailable':
    '当公共 RPC 将 txpool 端点保持私有时，待处理池页面显示为不可用。',
  'coverage.legend.whyTitle': '为什么数字可能与 Etherscan/Blockscout 不同',
  'coverage.legend.why1':
    'Etherscan 与 Blockscout 这类完整索引器运行一个从创世区块遍历每个区块、存储每笔交易与事件的索引器。它们的计数在构造上就是穷尽的。',
  'coverage.legend.why2':
    '本浏览器则直接读取节点：余额和 nonce 是实时的，已验证源代码等不可变数据会被缓存，历史来自窗口化扫描或抽样。每个页面都标注它实际遍历了什么，而不是暗示完整性。',
  'coverage.legend.why3':
    '因此这里的数字更小通常意味着扫描窗口更小或抽样更粗——而非链上缺少数据。请查看页面的覆盖度徽章来确认属于哪种情况。',
};
