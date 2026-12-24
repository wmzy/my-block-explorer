import type { AddressActivityMessages } from '../en/addressActivity';

export const addressActivity: { [K in keyof AddressActivityMessages]: string } = {
  // Token transfers panel: scan-mode toggle (token contracts) and standard filter.
  'addressActivity.tokenTransfers.modeGroupLabel': '代币转账扫描模式',
  'addressActivity.tokenTransfers.mode.token': '此代币的转账',
  'addressActivity.tokenTransfers.mode.tokenTitle': '由此代币合约发出的转账',
  'addressActivity.tokenTransfers.mode.participant': '涉及此地址的转账',
  'addressActivity.tokenTransfers.mode.participantTitle': '此地址作为发送方或接收方的转账',
  'addressActivity.tokenTransfers.standardGroupLabel': '代币转账标准筛选',
  'addressActivity.tokenTransfers.standard.all': '全部',
  'addressActivity.tokenTransfers.standard.erc20': 'ERC-20',
  'addressActivity.tokenTransfers.standard.erc721': 'ERC-721',
  'addressActivity.tokenTransfers.standard.erc1155': 'ERC-1155',
  'addressActivity.tokenTransfers.standard.erc1155Batch': 'ERC-1155 批量',
  'addressActivity.tokenTransfers.standard.erc20Or721': 'ERC-20/721',

  // Token transfers panel: loading, scan coverage and honesty notices.
  'addressActivity.tokenTransfers.scanning': '正在扫描代币转账…',
  'addressActivity.tokenTransfers.loadingPage': '正在加载页面…',
  'addressActivity.tokenTransfers.scanned': '扫描于 {time}',
  'addressActivity.tokenTransfers.invalidAddress':
    '无法为此地址扫描代币转账——请参阅本页的地址提示。',
  'addressActivity.tokenTransfers.windowBlocks': '{count} 个区块',
  'addressActivity.tokenTransfers.windowCappedBlocks': '区块窗口（已达扫描上限）',
  'addressActivity.tokenTransfers.partialEmpty':
    '扫描预算已耗尽，仅覆盖最近的 {window}——其中未发现代币转账。这并不证明不存在转账。',
  'addressActivity.tokenTransfers.partial':
    '部分覆盖——扫描预算已耗尽，仅覆盖最近的 {window}；更早的代币转账可能缺失。',
  'addressActivity.tokenTransfers.searchDeeper': '扩大搜索范围',
  'addressActivity.tokenTransfers.searchDeeperCapTitle': '已达到 RPC 预算上限',
  'addressActivity.tokenTransfers.completeWindow': '已扫描最近的 {window} 个区块。',
  'addressActivity.tokenTransfers.empty': '未发现代币转账',
  'addressActivity.tokenTransfers.sourceUnknown':
    '代币转账数据来源未知——此地址的扫描覆盖度未知，因此这并不证明不存在转账。请在外部区块浏览器上核实。',
  'addressActivity.tokenTransfers.indexContractEvents': '索引此合约的事件以获取完整历史 →',
  'addressActivity.tokenTransfers.noStandardTransfers': '本页没有 {standard} 转账',
  'addressActivity.tokenTransfers.emptyPage': '本页没有转账',

  // Token transfers panel: table headers and row cells.
  'addressActivity.tokenTransfers.timestampTitle': '扫描结果不提供时间戳',
  'addressActivity.tokenTransfers.timestampLegend': '扫描结果不提供时间戳。',
  'addressActivity.tokenTransfers.col.txHash': '交易哈希',
  'addressActivity.tokenTransfers.col.block': '区块',
  'addressActivity.tokenTransfers.col.age': '时间',
  'addressActivity.tokenTransfers.col.direction': '方向',
  'addressActivity.tokenTransfers.col.token': '代币',
  'addressActivity.tokenTransfers.col.standard': '标准',
  'addressActivity.tokenTransfers.col.from': '发送方',
  'addressActivity.tokenTransfers.col.to': '接收方',
  'addressActivity.tokenTransfers.col.amount': '数量',
  'addressActivity.tokenTransfers.direction.noneTitle':
    '所查看的代币合约发出了此日志；它既不是发送方也不是接收方',
  'addressActivity.tokenTransfers.direction.selfTitle': '发送给自身——余额不变',
  'addressActivity.tokenTransfers.direction.self': '自身',
  'addressActivity.tokenTransfers.direction.in': '转入',
  'addressActivity.tokenTransfers.direction.out': '转出',
  'addressActivity.tokenTransfers.amount.tokenId': 'ID {id}',
  'addressActivity.tokenTransfers.amount.tokenIdUnknown': 'ID ?',
  'addressActivity.tokenTransfers.amount.idsUnknown': '{value} 个 ID',
  'addressActivity.tokenTransfers.amount.idBatch': 'ID {id}（另有 {more} 个）',
  'addressActivity.tokenTransfers.amount.tokenIdValue': '代币 ID {value} {symbol}',

  // Transaction filter bar.
  'addressActivity.filter.toggle': '筛选',
  'addressActivity.filter.field.from': '发送方',
  'addressActivity.filter.field.to': '接收方',
  'addressActivity.filter.field.min': '最小金额',
  'addressActivity.filter.field.max': '最大金额',
  'addressActivity.filter.field.method': '方法（选择器）',
  'addressActivity.filter.weiPlaceholder': 'wei，例如 1000000000000000000',
  'addressActivity.filter.weiHint': '金额以 wei 计——1 个原生单位 = 10^18 wei。',
  'addressActivity.filter.methodHint': '4 字节选择器，例如 0xa9059cbb',
  'addressActivity.filter.scope': '筛选仅作用于所选窗口内已发现的交易——不会发起新的扫描。',
  'addressActivity.filter.apply': '应用',
  'addressActivity.filter.clear': '清除',
  'addressActivity.filter.fixFirst': '请先修正无效的字段',
  'addressActivity.filter.error.addressFormat': '地址格式无效——应为 0x 后跟 40 个十六进制字符',
  'addressActivity.filter.error.addressChecksum': '地址校验和无效——请全部使用小写粘贴后重试',
  'addressActivity.filter.error.amount': '金额无效——wei 必须是非负整数',
  'addressActivity.filter.error.selector': '选择器无效——应为 0x 后跟 8 个十六进制字符',

  // Internal transactions panel: scope note, depth control and deep-scan records.
  'addressActivity.internalTxns.scopeNote':
    '按需通过 {method} 追踪所选窗口内前 {depth} 笔已发现交易中的内部转账——这并非完整索引，且发现过程本身只是启发式的。',
  'addressActivity.internalTxns.scopeNoteWithDeeper':
    '按需通过 {method} 追踪所选窗口内前 {depth} 笔已发现交易中的内部转账（窗口内共有 {count} 笔——超出了该深度所能覆盖的范围）——这并非完整索引，且发现过程本身只是启发式的。',
  'addressActivity.internalTxns.traceDepth': '追踪深度',
  'addressActivity.internalTxns.recordsUnavailable': '深度扫描记录暂时不可用',
  'addressActivity.internalTxns.recordsTitle': '深度扫描记录',
  'addressActivity.internalTxns.recordsScope':
    '在深度扫描此地址发生变动的区块时记录——未扫描区块中、与之无关的交易内对此地址的内部调用不包含在内',
  'addressActivity.internalTxns.recordsShowing': '显示 {shown} 条，共 {total} 条',
  'addressActivity.internalTxns.badge.reverted': '已回滚',

  // Internal transactions panel: loading, error and honesty states.
  'addressActivity.internalTxns.scanningHistory': '正在扫描最近的链上历史…',
  'addressActivity.internalTxns.txListFailed':
    '已发现交易列表获取失败（{error}）——内部转账追踪依赖于该列表。',
  'addressActivity.internalTxns.nothingToTrace':
    '当前窗口内没有已发现的交易——没有可追踪的对象。内部转账存在于交易内部，因此空的已发现集合并不能说明任何情况。',
  'addressActivity.internalTxns.noInternalTransfers':
    '已追踪的交易中未发现内部转账。仅追踪了启发式发现的交易——这并不表示该地址没有内部转账。',

  // Internal transactions panel: summary line and table.
  'addressActivity.internalTxns.summary': '{rows} {rowUnit}，来自 {traced} {txUnit}',
  'addressActivity.internalTxns.unit.internalTransfer.one': '笔内部转账',
  'addressActivity.internalTxns.unit.internalTransfer.other': '笔内部转账',
  'addressActivity.internalTxns.unit.tracedTx.one': '笔已追踪交易',
  'addressActivity.internalTxns.unit.tracedTx.other': '笔已追踪交易',
  'addressActivity.internalTxns.scope.first': '已追踪前 {count} 笔已发现交易',
  'addressActivity.internalTxns.scope.page':
    '已追踪 {count} 笔已发现交易（已发现集合的第 {page} 页）',
  'addressActivity.internalTxns.col.parentTx': '父交易',
  'addressActivity.internalTxns.col.tx': '交易',
  'addressActivity.internalTxns.col.type': '类型',
  'addressActivity.internalTxns.col.from': '发送方',
  'addressActivity.internalTxns.col.to': '接收方',
  'addressActivity.internalTxns.col.value': '价值',
  'addressActivity.internalTxns.col.depth': '深度',
  'addressActivity.internalTxns.col.status': '状态',
  'addressActivity.internalTxns.notReported': '未报告',

  // NFT holdings panel.
  'addressActivity.nftHoldings.title': 'NFT 持仓（已发现）',
  'addressActivity.nftHoldings.standard.erc721': 'ERC-721',
  'addressActivity.nftHoldings.standard.erc1155': 'ERC-1155',
  'addressActivity.nftHoldings.erc721Count': '{count} 个代币 {unit}',
  'addressActivity.nftHoldings.erc1155Count': '{count} {unit} · 共 {total} 个单位',
  'addressActivity.nftHoldings.unit.tokenId.one': 'ID',
  'addressActivity.nftHoldings.unit.tokenId.other': 'ID',
  'addressActivity.nftHoldings.unit.id.one': '个 ID',
  'addressActivity.nftHoldings.unit.id.other': '个 ID',
  'addressActivity.nftHoldings.tokenAlt': '代币 {id}',
  'addressActivity.nftHoldings.metadataUnavailable': '元数据不可用',
  'addressActivity.nftHoldings.more': '另有 {count} 个',
  'addressActivity.nftHoldings.lastActivityBlock': '最近活动区块 {block}',
  'addressActivity.nftHoldings.dataInconsistent':
    '窗口内转出的单位数多于转入——受影响的 ID 显示为未持有',
  'addressActivity.nftHoldings.showingItems': '仅显示前 {shown} 项持仓，共 {total} 项',
  'addressActivity.nftHoldings.unclassified.one':
    '{count} 笔代币标准未解析（ERC-20 还是 ERC-721）的转账已排除。',
  'addressActivity.nftHoldings.unclassified.other':
    '{count} 笔代币标准未解析（ERC-20 还是 ERC-721）的转账已排除。',
  'addressActivity.nftHoldings.caveat': '基于已扫描的转账窗口发现——可能不完整。',

  // Balance history chart panel.
  'addressActivity.balanceHistory.title': '余额随时间变化（已发现）',
  'addressActivity.balanceHistory.txBadge': '{count} 笔交易',
  'addressActivity.balanceHistory.chartLabel': '基于 {count} 笔已发现交易的余额随时间变化',
  'addressActivity.balanceHistory.fact.now': '当前',
  'addressActivity.balanceHistory.fact.low': '最低',
  'addressActivity.balanceHistory.fact.high': '最高',
  'addressActivity.balanceHistory.searchedWindow': '已搜索最近的 {count} 个区块',
  'addressActivity.balanceHistory.caveat.computed': '基于已发现的交易计算——可能不完整。',
  'addressActivity.balanceHistory.caveat.residualGap':
    '已发现的变动与实时余额无法对账——最早一笔已发现交易之前的余额未知。',
  'addressActivity.balanceHistory.caveat.notAnchored':
    '实时余额不可用——仅显示已发现的变动，而非绝对余额。',
  'addressActivity.balanceHistory.caveat.truncated':
    '显示最新的 {shown} 笔，共 {total} 笔已发现交易。',
  'addressActivity.balanceHistory.empty.zeroBalance': '余额为零——没有可绘制的内容。',
  'addressActivity.balanceHistory.empty.noOutgoing': '没有转出的交易；无法扫描转入活动。',
  'addressActivity.balanceHistory.empty.searchFailed': '历史扫描失败——未发现任何内容。',
  'addressActivity.balanceHistory.empty.default': '没有可绘制的已发现交易。',
  'addressActivity.balanceHistory.unavailableWithReason': '余额历史不可用——{reason}。',
  'addressActivity.balanceHistory.unavailable': '余额历史不可用。',
  'addressActivity.balanceHistory.tick.unknownHistory':
    '历史未知——最早一笔已发现交易（区块 #{block}）之前的余额未知',
  'addressActivity.balanceHistory.tick.estimated':
    '最早一笔已发现交易（区块 #{block}）之前的估算余额——未知',
  'addressActivity.balanceHistory.tick.derived':
    '最早一笔已发现交易（区块 #{block}）之前的推算余额',
  'addressActivity.balanceHistory.tick.discoveredChange':
    '最早一笔已发现交易（区块 #{block}）之前的已发现变动——并非绝对余额',
  'addressActivity.balanceHistory.tick.current': '当前余额——{amount}',
  'addressActivity.balanceHistory.tick.block': '区块 #{block}——{amount}',

  // Approvals panel: header and toolbar.
  'addressActivity.approvals.title': '授权（已发现）',
  'addressActivity.approvals.scannedAt': '扫描时间：{time}',
  'addressActivity.approvals.scanLabel': '授权扫描',
  'addressActivity.approvals.manageOnRevoke': '在 revoke.cash 上管理 ↗',
  'addressActivity.approvals.degraded.one': '已发现 {count} 条授权，但无法从此 RPC 读取当前额度。',
  'addressActivity.approvals.degraded.other':
    '已发现 {count} 条授权，但无法从此 RPC 读取当前额度。',
  'addressActivity.approvals.empty.scanFailed': '授权扫描失败——未能发现任何授权。',
  'addressActivity.approvals.empty.partial': '扫描停止前未发现任何授权——这并不证明不存在。',
  'addressActivity.approvals.empty.complete':
    '已扫描窗口内未发现 ERC-20 授权——也未发现 ERC-721 或 ERC-1155 授权。',

  // Approvals panel: tables and row cells.
  'addressActivity.approvals.col.token': '代币',
  'addressActivity.approvals.col.kind': '类型',
  'addressActivity.approvals.col.spender': '花费者 / 操作者',
  'addressActivity.approvals.col.tokenId': '代币 ID',
  'addressActivity.approvals.col.allowance': '额度 / 范围',
  'addressActivity.approvals.col.block': '区块',
  'addressActivity.approvals.col.tx': '交易',
  'addressActivity.approvals.col.value': '数值',
  'addressActivity.approvals.kind.erc20': 'ERC-20',
  'addressActivity.approvals.kind.erc721': 'ERC-721',
  'addressActivity.approvals.kind.erc1155': 'ERC-1155',
  'addressActivity.approvals.allowance.erc721': '已授权',
  'addressActivity.approvals.allowance.erc721Title':
    'getApproved(tokenId) 仍指向该花费者（在扫描的头区块读取）',
  'addressActivity.approvals.allowance.erc1155': '全部代币 ID',
  'addressActivity.approvals.allowance.erc1155Title':
    '在扫描的头区块读取 isApprovedForAll(owner, operator) 为 true——该操作者可转移此合约的每一个代币 ID',
  'addressActivity.approvals.allowance.max': '最大额度',
  'addressActivity.approvals.allowance.rawTitle': '代币精度未知——原始值',
  'addressActivity.approvals.operatorTitle': '操作者 {address}',
  'addressActivity.approvals.spenderTitle': '花费者 {address}',
  'addressActivity.approvals.revoke': '撤销授权',
  'addressActivity.approvals.nothingToRevokeTitle': '无可撤销——当前读取结果显示没有仍有效的授权',
  'addressActivity.approvals.history.noValueTitle':
    '非数值授权——ERC-721 代币授权与 ERC-1155 操作者授权没有数量',

  // Approvals panel: caveats, history and unavailable states.
  'addressActivity.approvals.history.title': '授权历史',
  'addressActivity.approvals.caveat.discovered': '基于已扫描窗口发现；当前值在最新区块读取。',
  'addressActivity.approvals.caveat.window': '已在最近的 {count} 个区块中搜索授权日志。',
  'addressActivity.approvals.caveat.truncated': '显示前 100 条，共 {total} 条已发现授权。',
  'addressActivity.approvals.caveat.partial': '扫描在覆盖整个窗口前停止——更早的授权可能缺失。',
  'addressActivity.approvals.caveat.scanFailed': '扫描中途中止——比失败点更早的授权可能缺失。',
  'addressActivity.approvals.caveat.omitted':
    '当前读取结果显示已不再有效的授权会被省略（ERC-20 额度为 0、已撤销的 ERC-721 代币授权或 ERC-1155 操作者授权）。',
  'addressActivity.approvals.history.caveat.raw':
    '来自同一扫描窗口的原始授权事件——这不是完整的授权历史。',
  'addressActivity.approvals.history.caveat.truncated': '仅显示前 200 条事件；更早的事件已被丢弃。',
  'addressActivity.approvals.history.caveat.values':
    '数值为授予当时的额度，而非当前额度；ERC-20 的撤销授权显示为 0。',
  'addressActivity.approvals.unavailableWithReason': '授权不可用——{reason}。',
  'addressActivity.approvals.unavailable': '授权不可用。',
};
