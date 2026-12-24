import type { AddressMessages } from '../en/address';

export const address: { [K in keyof AddressMessages]: string } = {
  // 页头与顶层状态。
  'address.title': '地址详情',
  'address.error.invalidAddress': '无效地址',
  'address.loading': '正在加载地址信息…',
  'address.error.prefix': '错误：{message}',
  'address.notice.indexedOffline':
    '索引的地址详情不可用——本浏览器的索引后端未连接；下方的余额、nonce 和类型分类仍来自实时链上 RPC（各数据来源的详情见上方的覆盖度徽章）。',

  // 钓鱼警告——仅在存在标记时渲染；绝不是安全声明。
  'address.phishing.warning':
    '已知钓鱼地址——已被 Forta 钓鱼数据集标记（{source}）：{detail}。请勿向此地址转入资金。',
  'address.phishing.chainFallback': '链 {chainId}',
  'address.phishing.unnamedTag': '未命名标签',
  'address.phishing.detailWithLabels': '{tag}（{labels}）',

  // 分区锚点（跳转标签）；概览卡片标题复用第一项。
  'address.section.overview': '概览',
  'address.section.tokenHoldings': '代币持仓',
  'address.section.knownTokens': '已知代币',
  'address.section.nftHoldings': 'NFT 持仓',
  'address.section.approvals': '授权',
  'address.anchorNav.label': '跳转到各部分',

  // 覆盖度徽章中按数据来源列出的详情行。
  'address.coverage.realtime.failed': '余额与 nonce：实时 RPC 读取失败——这些值当前不可用',
  'address.coverage.realtime.loading': '余额与 nonce：正在从实时链上 RPC 读取…',
  'address.coverage.realtime.live': '余额与 nonce：在最新区块实时从链上 RPC 读取',
  'address.coverage.indexed.failed':
    '索引详情（验证状态、合约名称、创建信息）：本浏览器的索引后端未连接——这些行需要它，而余额、nonce 和类型分类仍来自实时链上 RPC',
  'address.coverage.indexed.loading':
    '索引详情（验证状态、合约名称、创建信息）：正在从浏览器索引加载…',
  'address.coverage.indexed.cached':
    '索引详情（验证状态、合约名称、创建信息）：已缓存在本浏览器的本地索引中——并非实时链上读取',
  'address.coverage.window.lastBlocks': '最近 {count} 个区块',
  'address.coverage.window.capped': '有上限的区块窗口',
  'address.coverage.tx.failed': '交易历史：历史搜索失败——请在交易标签页重试',
  'address.coverage.tx.deferred': '交易历史：扫描已推迟——按需从交易标签页运行',
  'address.coverage.tx.loading': '交易历史：启发式扫描进行中…',
  'address.coverage.tx.indexed':
    '交易历史：由 {host} 提供索引（外部索引源）——覆盖度为部分；无法在本地验证完整性',
  'address.coverage.tx.deepScanComplete':
    '交易历史：完整（深度扫描）——已从创世区块逐块走查并验证余额检查点，因此没有遗漏任何外部交易（内部转账和代币转账保留在各自的标签页中）',
  'address.coverage.tx.complete':
    '交易历史：已确认外部交易的完整发现——内部转账（内部交易标签页）和代币转账（代币转账标签页）不在扫描范围内',
  'address.coverage.tx.noOutgoing':
    '交易历史：未发现转出交易（nonce 为 0）——没有完整索引器就无法检测转入活动',
  'address.coverage.tx.indexerFallback':
    '交易历史：外部索引源 {host} 失败——显示{window}内的启发式 RPC 扫描——代币转账和内部转账在各自的标签页中，不包含在此处',
  'address.coverage.tx.heuristic':
    '交易历史：外部交易通过启发式在{window}内发现——代币转账和内部转账在各自的标签页中，不包含在此处',
  'address.coverage.tx.searchFailed': '交易历史：搜索超时——暂时不可用，并非空结果',
  'address.coverage.tx.zeroBalance':
    '交易历史：无法扫描——余额历史启发式需要非零余额，因此对它而言转入活动不可见',
  'address.coverage.tx.none': '交易历史：发现扫描未提供任何覆盖',
  'address.coverage.tx.unknownSource':
    '交易历史：数据来源未知（覆盖度信息之前的缓存）——可能不完整；请在外部区块浏览器上核对',
  'address.coverage.transfers.failed': '代币转账：扫描失败——请查看代币转账标签页',
  'address.coverage.transfers.notScanned':
    '代币转账：尚未扫描——可在概览卡片或代币转账标签页中选择开启',
  'address.coverage.transfers.loading': '代币转账：按需日志扫描进行中…',
  'address.coverage.transfers.discovered':
    '代币转账：由有上限的区块窗口内的按需日志扫描发现（ERC-20/721/1155）',
  'address.coverage.holdings.failed': '持仓与 NFT：不可用——转账扫描失败',
  'address.coverage.holdings.notComputed': '持仓与 NFT：尚未计算——由代币转账扫描汇总而来',
  'address.coverage.holdings.loading': '持仓与 NFT：随扫描进行逐步汇总…',
  'address.coverage.holdings.discovered':
    '持仓与 NFT：基于已发现转账的净额汇总——仅为近似值，绝非完整索引器的持仓列表',
  'address.coverage.labels.failed': '标签：浏览器后端不可达——个人标注不可用',
  'address.coverage.labels.loading': '标签：正在加载你保存的标注…',
  'address.coverage.labels.saved':
    '标签：你的个人标注，存储在浏览器后端的本地数据库中（可在其中编辑，并非链上数据）',

  // 概览卡片。
  'address.field.address': '地址',
  'address.field.label': '标签',
  'address.field.balance': '余额',
  'address.field.tokenHoldings': '代币持仓（已发现）',
  'address.field.outgoingNonce': '转出交易（nonce）',
  'address.field.type': '类型',
  'address.field.contractName': '合约名称',
  'address.field.verificationStatus': '验证状态',
  'address.field.contract': '合约',
  'address.field.token': '代币',
  'address.field.createdAtBlock': '创建所在区块',
  'address.field.contractCreator': '合约创建者',
  'address.field.proxyType': '代理类型',
  'address.field.implementation': '实现合约',
  'address.field.latestBlock': '最新区块',
  'address.field.lastUpdated': '最后更新',
  'address.field.externalTools': '外部工具',
  'address.field.topHolders': '主要持有者（已发现）',
  'address.value.loading': '加载中…',
  'address.value.na': '不适用',
  'address.balance.error': '余额加载失败',
  'address.nonce.error': '计数加载失败',
  'address.nonce.hintTitle': '交易历史仅为部分发现——请查看交易标签页',
  'address.nonce.hintAria': '关于交易历史覆盖度',
  'address.type.delegated': '委托 EOA（EIP-7702）',
  'address.type.delegatedTitle': 'EIP-7702 委托——代码由 {target} 执行',
  'address.type.delegateFallback': '其委托合约',
  'address.type.contract': '合约',
  'address.type.eoa': '外部账户（EOA）',
  'address.type.unknown': '未知',
  'address.verification.verified': '已验证',
  'address.verification.partial': '部分验证',
  'address.verification.unverified': '未验证',
  'address.link.readViaDelegate': '通过委托合约读取 →',
  'address.link.viewContract': '查看合约详情 →',
  'address.link.viewToken': '查看代币详情 →',
  'address.link.viewTokenPage': '查看代币页面',
  'address.proxy.eip7702': 'EIP-7702 委托账户',
  'address.proxy.standard': '标准代理',
  'address.lastUpdated.value': '更新于 {time}',
  'address.tokenOverview.title': '代币概览',

  // 代币持仓与主要持有者（均由已发现的转账扫描汇总而来）。
  'address.action.scanTokenTransfers': '扫描代币转账',
  'address.holdings.notScanned': '尚未对此地址扫描代币转账。',
  'address.holdings.scanning': '正在扫描代币转账…',
  'address.holdings.scanFailed': '扫描失败——请查看代币转账标签页。',
  'address.holdings.empty': '已发现的转账中没有非零代币持仓。',
  'address.holdings.estimatedValue': '估值 {value}',
  'address.holdings.caveat': '基于已发现的转账——可能不完整',
  'address.holdings.caveatPriced': '基于已发现的转账——可能不完整 · 有市场价处按市场价估值',
  'address.holders.notScanned': '持有者由代币转账发现——尚未对此地址进行任何扫描。',
  'address.holders.empty': '已扫描的转账中未发现持有者。',
  'address.holders.excluded': '已排除的非 ERC-20 行：{count}',
  'address.holdings.row.onChain': '链上 {verified} {discovered}',
  'address.holdings.row.discovered': '发现 {amount}',
  'address.holdings.row.verified': '{amount}（已经链上验证）',
  'address.holdings.row.erc721': '{count} 个 id',
  'address.holdings.row.erc1155': 'ID {id} × {amount}',
  'address.holdings.row.standardUnresolved': '{amount}（标准未解析）',

  // 概览标题下方的已发现汇总行。
  'address.summaryStats.firstSeen': '首次出现',
  'address.summaryStats.lastSeen': '最近出现',
  'address.summaryStats.totalIn': '转入总量',
  'address.summaryStats.totalOut': '转出总量',
  'address.summaryStats.block': '区块 {block}',
  'address.summaryStats.caveat': '◍ 统计所选窗口内的{scope}——并非全生命周期总量。',
  'address.summaryStats.scope.newest': '最新 {shown} 笔（共发现 {total} 笔）',
  'address.summaryStats.scope.discovered': '已发现的 {count} 笔交易',

  // 活动卡片：标签页、工具栏与外部交易表。
  'address.activity.groupLabel': '最近活动',
  'address.tab.transactions': '交易',
  'address.tab.transfers': '代币转账',
  'address.tab.internal': '内部交易',
  'address.action.refresh': '刷新',
  'address.action.exportCsv': '导出 CSV',
  'address.export.title': '下载 CSV',
  'address.export.waiting': '等待交易列表稳定…',
  'address.export.listFailed': '交易列表加载失败——导出跟随列表',
  'address.export.noBackend': '后端未连接——无法导出',
  'address.tx.externalOnlyNote':
    '此列表仅包含外部交易——内部转账在内部交易标签页中追踪，代币转账在代币转账标签页中。',
  'address.tx.indexedBy':
    '由 {host} 提供——外部索引源，而非本地 RPC 扫描。覆盖度为部分：无法在此验证该提供方的完整性。',
  'address.tx.indexerFallback': '外部索引源 {host} 失败——改为显示启发式 RPC 结果。',
  'address.tx.scanning': '正在扫描最近的链上历史…',
  'address.tx.searchFailed': '交易搜索失败（超时）。历史暂时不可用——这不是空结果。',
  'address.action.retrySearch': '重试搜索',
  'address.tx.zeroBalance.known': '该地址已发送 {count} 笔交易（nonce）。',
  'address.tx.zeroBalance.unknown': '该地址已发送未知数量的交易（nonce 不可用）。',
  'address.tx.zeroBalance.tail':
    '{head}由于余额历史启发式需要非零余额，无法扫描转入活动；代币活动从不扫描。',
  'address.tx.noOutgoing':
    '未发现转出交易。没有完整索引器就无法检测转入交易——请在外部区块浏览器上核对。',
  'address.tx.partialHistory':
    '部分历史 - 交易通过启发式发现（原生代币转账，{window}）。代币转账和合约交互可能缺失。',
  'address.window.lastBlocks': '最近 {count} 个区块内',
  'address.window.capped': '有上限的区块窗口内',
  'address.action.searchDeeper': '扩大搜索范围',
  'address.tx.searchDeeperCapTitle': '已达 RPC 预算上限',
  'address.tx.emptyComplete': '未发现交易',
  'address.tx.emptyIndexed': '{host} 未报告任何交易。',
  'address.tx.sourceUnknown': '交易数据来源未知——历史可能不完整。请在外部区块浏览器上核对。',
  'address.tx.filterEmpty':
    '此窗口内没有符合当前筛选条件的已发现交易。筛选只会收窄已发现的集合——绝不会扩大覆盖度。',
  'address.tx.pageEmpty': '此页没有交易',
  'address.tx.pageInfo': '第 {page} / {total} 页 • {phrase}',
  'address.tx.count.matching': '{count} 笔匹配的已发现交易',
  'address.tx.count.complete': '{count} 笔交易',
  'address.tx.count.discovered': '至少发现 {count} 笔交易',
  'address.tx.col.txnHash': '交易哈希',
  'address.tx.col.block': '区块',
  'address.tx.col.age': '时间',
  'address.tx.col.direction': '方向',
  'address.tx.col.from': '发送方',
  'address.tx.col.to': '接收方',
  'address.tx.col.value': '价值',
  'address.tx.col.status': '状态',
  'address.tx.direction.in': '转入',
  'address.tx.direction.out': '转出',
  'address.tx.direction.self': '自转',

  // 已知代币面板。
  'address.knownTokens.more': '还有 {count} 个 →',
  'address.knownTokens.empty': '已检查的 {count} 个已知代币均未持有。',
  'address.knownTokens.caveat': '已检查 {count} 个已知代币——实时余额，并非完整的资产列表',
  'address.knownTokens.baseUnitsTitle': '{amount} 基础单位',
  'address.knownTokens.decimalsUnknownTitle': '代币精度未知——原始值',

  // 跨链存在情况条。
  'address.crossChain.label': '跨链存在情况',
  'address.crossChain.probingListLabel': '正在探测其他网络',
  'address.crossChain.probing': '正在探测其他网络…',
  'address.crossChain.onNetworks.one': '在 {count} 个其他网络上检测到',
  'address.crossChain.onNetworks.other': '在 {count} 个其他网络上检测到',
  'address.crossChain.probingFailed': '{count} 个探测失败',
  'address.crossChain.noneDetected': '在 {count} 个其他网络上未检测到',
  'address.crossChain.framing': '在其他网络上检测到（有界探测——并非完整的跨链历史）',
  'address.crossChain.chipUnavailable': '{chain} · 不可用',

  // 无效地址页。
  'address.invalid.format': '不是有效的地址格式——应为 0x 后跟 40 个十六进制字符。',
  'address.invalid.checksum':
    '此地址的校验和无效——其大小写形式与 EIP-55 校验和不一致。请从可信来源复制地址，或使用下方的全小写形式。',
  'address.invalid.openLowercase': '打开全小写形式 →',

  // 标签 / 备注编辑行。
  'address.label.addAction': '+ 添加标签或备注',
  'address.label.unavailable': '标签不可用',
  'address.label.placeholder.label': '标签（可选）',
  'address.label.inputAria': '地址标签',
  'address.label.placeholder.note': '备注（可选）',
  'address.label.noteInputAria': '地址标签备注',
  'address.label.reason.empty': '请输入标签或备注',
  'address.label.reason.labelTooLong': '标签修剪后最多 {max} 个字符',
  'address.label.reason.noteTooLong': '备注最多 {max} 个字符',
  'address.label.saveTitle': '保存标签',
  'address.label.action.save': '保存',
  'address.label.action.cancel': '取消',
  'address.label.action.remove': '移除',
  'address.label.removeTitle': '移除已保存的标注',
  'address.label.adminTokenHint': '在 ⚙ RPC 设置中设置管理员令牌以编辑标签',
  'address.label.saveErrorFallback': '保存标签失败',
  'address.label.moveLegacyAction': '将仅存于浏览器的备注移到这里',
  'address.label.moveLegacyTitle': '将仅存于浏览器的备注移到此浏览器的标注行中',
  'address.label.noteAria': '此标注带有备注',
  'address.label.builtin': '内置',
  'address.label.builtinTitle': '随浏览器捆绑——编辑或删除后即归你所有',
  'address.label.pack': '公共标签包',
  'address.label.packTitle': '来自已安装的公共标签包——编辑后即归你所有',
  'address.label.updated': '更新于 {time}',
  'address.label.editAria': '编辑标签',
};
