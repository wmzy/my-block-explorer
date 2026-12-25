import type { TokensMessages } from '../en/tokens';

export const tokens: { [K in keyof TokensMessages]: string } = {
  'tokens.title': '代币',
  'tokens.caveat.directory':
    '本链上的已知代币——一份精选列表加上在本浏览器中打开过的代币。并非完整注册表。',
  'tokens.filter.placeholder': '按符号、名称或地址筛选...',
  'tokens.coverage.discovered':
    '一份精选列表加上在本浏览器中打开过的代币；并非完整的链上注册表。',
  'tokens.coverage.enrichmentFailed':
    '运行时补充失败——本次渲染的符号/精度/供应量值不可用，或回退到精选提示。',
  'tokens.coverage.enriched': '通过一次 Multicall3 批次读取运行时符号/名称/精度/供应量。',
  'tokens.coverage.usd': 'USD 数值是 DefiLlama 的即期抽样，并非历史真实值。',
  'tokens.error.details': '获取代币详情失败',
  'tokens.empty.noMatch': '没有与“{q}”匹配的代币',
  'tokens.empty.none': '本链尚无已知代币——打开一个代币页面即可将其添加到这里',
  'tokens.col.token': '代币',
  'tokens.col.standard': '标准',
  'tokens.col.price': '价格',
  'tokens.col.source': '来源',
  'tokens.provenance.curated': '精选',
  'tokens.provenance.viewed': '已浏览',
  'tokens.filter.count': '{total} 个代币中有 {visible} 个匹配“{q}”',

  'token.title': '代币',
  'token.titleFallback': '代币',
  'token.notToken.title': '此地址不是代币合约',
  'token.notToken.delegatedEoa':
    '此地址是 EIP-7702 委托账户——它借用其他合约的代码，但本身并非代币合约。',
  'token.notToken.noInterface':
    '此处部署了一个合约，但标准的代币探测（name、symbol、decimals、totalSupply）均无响应——它并非 ERC-20 风格的代币。',
  'token.notToken.address': '地址',
  'token.notToken.nextStep': '下一步',
  'token.viewAsAddress': '以地址查看 →',
  'token.viewContract': '查看合约页面 →',
  'token.codeError': '无法读取此地址的链上代码：{error}',
  'token.checking': '正在检查代币合约…',
  'token.readingInterface': '正在读取代币接口…',
  'token.interfaceError':
    '无法通过 RPC 读取代币接口——这并不代表对该地址的判定。请重试，或改用地址与合约视图。',

  'token.overview.title': '代币概览',
  'token.overview.price': '价格',
  'token.overview.marketCap': '市值',
  'token.overview.viaDefiLlama': '来自 DefiLlama',

  'token.priceHistory.title': '价格历史',
  'token.priceHistory.via': '来自 DefiLlama',
  'token.priceHistory.viaConfidence': '来自 DefiLlama · 置信度 {pct}%',
  'token.priceHistory.windowAria': '价格历史窗口',
  'token.priceHistory.windowOption': '{days} 天',
  'token.priceHistory.loading': '正在加载价格历史',
  'token.priceHistory.unavailable': '价格历史不可用——{reason}。',
  'token.priceHistory.chartAria':
    '过去 {days} 天通过 DefiLlama 获取的 USD 价格——低 {low}，高 {high}，最新 {latest}',
  'token.priceHistory.latestTitle': '最新 {price} · {date}',
  'token.priceHistory.spotTitle': '实时即期 {price}',
  'token.priceHistory.low': '低',
  'token.priceHistory.high': '高',
  'token.priceHistory.latest': '最新',
  'token.priceHistory.live': '实时',

  'token.riskScan.title': '合约函数（风险扫描）',
  'token.riskScan.empty':
    '在已验证的 ABI 中未发现 mint、pause、blacklist、upgrade、ownership 或 fee-control 函数。',
  'token.riskScan.footnote':
    '对已验证 ABI 的静态扫描——仅说明函数存在，并非审计；存在 ≠ 可到达。',

  'token.holders.title': '主要持有者（已发现）',
  'token.holders.scanning': '正在扫描代币转账…',
  'token.holders.scanFailed': '扫描失败——请查看下方的“代币转账”部分。',
  'token.holders.empty': '在已扫描的转账中未发现持有者。',
  'token.holders.caveat': '发现自已扫描窗口——可能不完整',
  'token.holders.caveatExcluded':
    '发现自已扫描窗口——可能不完整（已排除非 ERC-20 记录：{count}）',

  'token.mintBurn.title': '铸造 / 销毁（已发现）',
  'token.mintBurn.mintEvents': '铸造事件',
  'token.mintBurn.minted': '已铸造',
  'token.mintBurn.burnEvents': '销毁事件',
  'token.mintBurn.burned': '已销毁',
  'token.mintBurn.amountsTitle':
    '金额按 ERC-20 语义计算——标准未经验证的代币不会求和',
  'token.mintBurn.caveat': '发现自已扫描窗口——可能不完整',
  'token.mintBurn.caveatUnproven':
    '发现自已扫描窗口——可能不完整（代币标准未验证——仅统计事件数，未对金额求和）',

  'token.transfers.title': '代币转账',

  'token.nft.title': '条目（已发现）',
  'token.nft.caveat':
    '最多显示从已扫描转账中发现的 {limit} 个条目——并非完整的藏品供应量。',
  'token.nft.tileTitle': '代币 id {id}——点击复制该 id',
  'token.nft.tileAria': '代币 id {id}，复制该 id',
  'token.nft.altFallback': '代币 {id}',
  'token.nft.noMetadataTitle': '该合约没有此代币 id 可解析的 metadata URI',
  'token.nft.noMetadata': '无元数据',
  'token.nft.unavailableTitle': '无法获取元数据（传输失败）——可重试',
  'token.nft.unavailable': '元数据不可用',
  'token.nft.retrying': '重试中…',
  'token.nft.retry': '重试',
  'token.nft.burnedTitle': '在已扫描窗口内销毁的单位多于铸造——净值下限为 0',
  'token.nft.burned': '已销毁',
  'token.nft.amountTitle': '已扫描窗口内的净铸造单位（铸造减销毁）',
};
