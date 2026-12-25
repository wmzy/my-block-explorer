import type { TxCardsMessages } from '../en/txCards';

export const txCards: { [K in keyof TxCardsMessages]: string } = {
  // Unit titles and suffixes shared by several cards.
  'txCards.unit.weiTitle': '{value} wei',
  'txCards.unit.baseUnitsTitle': '{value} 基本单位',
  'txCards.unit.rawUnits': '{amount}（原始单位）',

  // Labels shared across cards.
  'txCards.label.sender': '发送方',
  'txCards.label.nonce': 'nonce',
  'txCards.label.paymaster': 'Paymaster',
  'txCards.label.status': '状态',
  'txCards.label.actualGasCost': '实际 gas 费用',
  'txCards.label.actualGasUsed': '实际 gas 用量',
  'txCards.label.authority': '授权方',
  'txCards.label.delegatesTo': '委托目标',
  'txCards.label.chainId': '链 ID',
  'txCards.label.method': '方法',
  'txCards.label.function': '函数',
  'txCards.label.innerCallTarget': '内部调用目标',
  'txCards.label.innerValue': '内部价值',
  'txCards.label.operation': '操作',
  'txCards.label.innerMethod': '内部方法',
  'txCards.label.signatures': '签名',

  // Table column headers (balance changes, gas by opcode, hot PCs).
  'txCards.col.address': '地址',
  'txCards.col.asset': '资产',
  'txCards.col.change': '变化',
  'txCards.col.beforeAfter': '变化前 → 变化后',
  'txCards.col.usd': 'USD',
  'txCards.col.opcode': '操作码',
  'txCards.col.count': '次数',
  'txCards.col.gas': 'gas',
  'txCards.col.share': '占比',
  'txCards.col.frame': '帧',
  'txCards.col.pc': 'PC',

  // Account Abstraction (ERC-4337).
  'txCards.aa.title': '账户抽象（ERC-4337）',
  'txCards.aa.meta': '{count} {unit} · EntryPoint {version}',
  'txCards.aa.opUnit.one': '个 UserOperation',
  'txCards.aa.opUnit.other': '个 UserOperation',
  'txCards.aa.calldataNotDecodable': 'calldata 无法解码——以下字段来自 UserOperationEvent',
  'txCards.aa.noPaymasterTitle': '没有 paymaster——由账户自己支付 gas',
  'txCards.aa.noEventTitle': '没有与此操作匹配的 UserOperationEvent',
  'txCards.aa.success': '✓ 成功',
  'txCards.aa.failed': '✗ 失败',

  // EIP-7702 authorizations.
  'txCards.auth.title': 'EIP-7702 授权',
  'txCards.auth.notReported': '节点未报告',
  'txCards.auth.notReportedTitle': '此节点未报告签名的 EOA',

  // Confirmations.
  'txCards.confirmations.aboveHeadTitle': '交易所在区块高于当前链头（可能已被重组出局）',

  // Event log entries.
  'txCards.log.entry': '日志 #{n}',
  'txCards.log.entryWithIndex': '日志 #{n}（索引 {index}）',

  // Function call.
  'txCards.call.title': '函数调用',
  'txCards.call.rawInputTitle': '原始输入',

  // Resolved signature name.
  'txCards.sig.moreCandidates': '（另有 {count} 个）',

  // Revert reason.
  'txCards.revert.title': '回滚原因（尽力而为）',
  'txCards.revert.checking': '正在检查回滚原因…',
  'txCards.revert.unavailable':
    '原因不可用——重放该调用没有返回回滚字符串。在没有归档状态的节点上，重放较早的交易可能失败。',
  'txCards.revert.caveat': '基于区块末状态重放——同一区块中更早的交易可能改变结果。',

  // Safe-style multisig.
  'txCards.safe.title': 'Safe 风格多签（execTransaction）',
  'txCards.safe.noInnerMethod': '无（原生币转账）',
  'txCards.safe.signatureSummary': '≈{count} {unit}（{bytes} 字节）',
  'txCards.safe.unit.signature.one': '个签名',
  'txCards.safe.unit.signature.other': '个签名',
  'txCards.safe.caveat':
    '根据 0x6a761202 calldata 选择器和 ABI 形状检测到——这并不能验证目标合约是 Gnosis Safe。签名数量为估算值：approved-hash 与合约签名不会按 65 字节的 ECDSA 条目打包。',

  // State changes (prestate diff / replay).
  'txCards.stateDiff.title': '状态变更',
  'txCards.stateDiff.meta': '{accounts} 个账户 · {slots} 个存储槽 · {source}',
  'txCards.stateDiff.fetching': '正在获取状态变更…',
  'txCards.stateDiff.unsupported':
    '此 RPC 不支持状态变更——该端点既未实现 debug_traceTransaction（prestateTracer），也未实现 trace_replayTransaction。此页面上的其他内容不受影响。',
  'txCards.stateDiff.empty': '未报告任何状态变更。',
  'txCards.stateDiff.timeout': '此 RPC 未在 {seconds} 秒内返回状态变更。',
  'txCards.stateDiff.fetchFailed': '无法从此 RPC 获取状态变更。',
  'txCards.stateDiff.caveat':
    '由节点基于自身状态重新执行；历史交易需要归档状态。存储行取决于节点的 tracer——关闭了存储捕获的节点不会报告任何存储行。',
  'txCards.stateDiff.created': '已创建',
  'txCards.stateDiff.deleted': '已删除',
  'txCards.stateDiff.balance': '余额',
  'txCards.stateDiff.nonce': 'nonce',
  'txCards.stateDiff.code': '代码',
  'txCards.stateDiff.bytesLabel': '{count} 字节',
  'txCards.stateDiff.codeDeployed': '已部署 · {size}',
  'txCards.stateDiff.codeRemoved': '已移除 · 原为 {size}',
  'txCards.stateDiff.codeResized': '已更改 · {from} → {to}',
  'txCards.stateDiff.codeChanged': '已更改',
  'txCards.stateDiff.slotLabel': '存储槽 {slot}',
  'txCards.stateDiff.slotMember': '{label}（{type}）',
  'txCards.stateDiff.computedSlot': '计算得出的存储槽',
  'txCards.stateDiff.moreSlots': '另有 {count} 个存储槽未显示',

  // Balance changes.
  'txCards.balance.title': '余额变化',
  'txCards.balance.meta': '{addresses} 个地址 · {changes} 项变化',
  'txCards.balance.tableLabel': '余额变化',
  'txCards.balance.tokenBeforeAfterTitle': '不读取代币在变化前后的余额；只读取变化量。',
  'txCards.balance.fetching': '正在获取余额变化…',
  'txCards.balance.unsupported':
    '余额变化不可用——此 RPC 不支持状态追踪。由于无法读取原生币的变化，也不会单独显示代币行。',
  'txCards.balance.empty': '未报告任何余额变化。',
  'txCards.balance.timeout': '此 RPC 未在 {seconds} 秒内返回余额变化。',
  'txCards.balance.fetchFailed': '无法从此 RPC 获取余额变化。',
  'txCards.balance.caveat':
    '只包含此交易触及的余额。代币行是 Transfer 事件的净变化；不读取代币在变化前后的余额。',

  // Opcode trace card.
  'txCards.opcode.title': '操作码与 gas',
  'txCards.opcode.metaJoin': '{first} · {second}',
  'txCards.opcode.metaSteps': '{count} 步',
  'txCards.opcode.metaFrames': '{count} 帧',
  'txCards.opcode.metaFailed': '{count} 个失败',
  'txCards.opcode.unsupported':
    '此 RPC 不支持操作码追踪——该端点未实现带默认 struct logger 的 debug_traceTransaction。此页面上的其他内容不受影响。',
  'txCards.opcode.empty':
    '此节点未报告任何操作码步骤。普通转账不运行任何字节码；Anvil 只有在以 --steps-tracing 启动时才记录操作码步骤。',
  'txCards.opcode.noCallTracer':
    '调用帧无法与 call tracer 对齐——帧标签由深度推断，调用 gas 可能包含转发的 gas。',
  'txCards.opcode.failedFallback': '失败',
  'txCards.opcode.noStepsRecorded': '未记录步骤',
  'txCards.opcode.revertPc': '回滚：pc {pc} · {op}',
  'txCards.opcode.revertPcOnly': '回滚：pc {pc}',
  'txCards.opcode.lastStepPc': '最后一步：pc {pc} · {op}',
  'txCards.opcode.lastStepPcOnly': '最后一步：pc {pc}',
  'txCards.opcode.step.pc': 'pc {pc}',
  'txCards.opcode.step.gas': 'gas {gas}',
  'txCards.opcode.step.depth': '深度 {depth}',
  'txCards.opcode.partialNote':
    '仅显示 {total} 步中的前 {analyzed} 步；汇总只覆盖已分析的前缀。',
  'txCards.opcode.failedFramesTitle': '失败的帧',
  'txCards.opcode.gasByOpcodeTitle': '按操作码统计 gas',
  'txCards.opcode.moreOpcodes': '按 gas 排序，显示前 {shown} 个操作码（共 {total} 个）。',
  'txCards.opcode.hotPcsTitle': '热点 PC',
  'txCards.opcode.caveat':
    'gas 为节点的 struct logger 报告的每个操作码自身消耗；调用类操作码转发的 gas 已被排除，不会重复计算。交易的固有 gas 与 gas 退款不在此表中。',
  'txCards.opcode.fetching': '正在获取操作码追踪…',
  'txCards.opcode.timeout': '此 RPC 未在 {seconds} 秒内返回操作码追踪。',
  'txCards.opcode.fetchFailed': '无法从此 RPC 获取操作码追踪。',
  'txCards.opcode.showMore': '显示更多',

  // Opcode frame inspector.
  'txCards.opcode.frame.inspectTitle': '检查帧',
  'txCards.opcode.frame.frameToInspectLabel': '要检查的帧',
  'txCards.opcode.frame.option': '{label} · {count} 步',
  'txCards.opcode.frame.noTarget':
    '没有目标地址：调用帧无法与 call tracer 对齐，因此无法定位字节码。',
  'txCards.opcode.frame.noInitCode':
    '没有初始化代码：call tracer 报告此创建帧时未带其输入，因此无法定位字节码。',
  'txCards.opcode.frame.loadDisassembly': '加载反汇编',
  'txCards.opcode.frame.readingCode': '正在读取代码…',
  'txCards.opcode.frame.codeSummary': '{bytes} 字节 · {instructions} 条指令 · {origin}',
  'txCards.opcode.frame.origin.initCode': '来自调用追踪的初始化代码',
  'txCards.opcode.frame.origin.priorBlockUnknown': '在交易所在区块的前一个区块读取的代码',
  'txCards.opcode.frame.origin.priorBlock': '在区块 {block}（交易所在区块的前一个区块）读取的代码',
  'txCards.opcode.frame.origin.block': '在区块 {block} 末尾读取的代码',
  'txCards.opcode.frame.origin.latest': '最新区块上的当前代码',
  'txCards.opcode.frame.latestCodeCaveat':
    '此节点无法提供交易所在区块的状态；显示的是最新代码，可能与实际执行的字节码不同。',
  'txCards.opcode.frame.noCode':
    '{address} 处没有字节码：该账户在此区块没有代码（预编译、已销毁或之后才创建）。',
  'txCards.opcode.frame.codeFailed': '无法从此 RPC 读取该帧的代码。',
  'txCards.opcode.frame.loadStack': '加载栈',
  'txCards.opcode.frame.fetchingStack': '正在获取栈追踪…',
  'txCards.opcode.frame.stackLoaded': '栈已加载',
  'txCards.opcode.frame.stackUnsupported':
    '此 RPC 不支持栈追踪——带栈快照的 debug_traceTransaction 不可用。',
  'txCards.opcode.frame.stackTimeout': '此 RPC 未在 {seconds} 秒内返回栈追踪。',
  'txCards.opcode.frame.stackFailed': '无法从此 RPC 获取栈追踪。',
  'txCards.opcode.frame.sourceMapLoading': '正在加载源码映射…',
  'txCards.opcode.frame.sourceMapFailed': '无法从浏览器 API 加载源码映射。',
  'txCards.opcode.frame.sourceMapOffline': '源码映射需要浏览器 API——后端未连接。',
  'txCards.opcode.frame.sourceMapTimeout': '浏览器 API 未在 {seconds} 秒内返回源码映射。',
  'txCards.opcode.frame.sourceMapUnavailable':
    '此合约没有可用的源码映射——源码位置来自 Sourcify 验证或本地编译的合约。',
  'txCards.opcode.frame.sourceMapNoTarget': '没有源码映射：此创建帧没有已创建合约地址。',
  'txCards.opcode.frame.sourceMapUnmapped': '源码映射已加载，但这些指令都没有映射到源码行。',
  'txCards.opcode.frame.sourceMapLatestCaveat':
    '源码映射来自已存储的合约源码；代码读自最新区块，因此行号可能不匹配。',
  'txCards.opcode.frame.viewGroupLabel': '检查器视图',
  'txCards.opcode.frame.viewExecuted': '执行路径',
  'txCards.opcode.frame.viewDisassembly': '反汇编',
  'txCards.opcode.frame.stepsUnavailable':
    '超过 {max} 步的追踪不保留步骤列表；请加载栈以查看已分析的前缀。',
  'txCards.opcode.frame.emptyStack': '空栈',
  'txCards.opcode.frame.stackTruncated': '栈片段上限为 {cap} 步；显示 {total} 步中的前 {cap} 步。',
  'txCards.opcode.frame.showingSteps': '显示 {total} 步中的 {shown} 步',
  'txCards.opcode.frame.executedOnly': '仅显示已执行',
  'txCards.opcode.frame.disassemblyEmpty': '在已分析的步骤范围内，此帧没有已执行的指令。',
  'txCards.opcode.frame.showingInstructions': '显示 {total} 条指令中的 {shown} 条',
  'txCards.opcode.frame.truncatedTitle': 'PUSH 立即数被代码末尾截断。',
  'txCards.opcode.frame.undefinedOpcode': '未定义的操作码。',
  'txCards.opcode.frame.instructionTitleTruncated': '{description} {note}',

  // Token transfers card.
  'txCards.transfers.title': '代币转账',
  'txCards.transfers.tokenId': '代币 ID {id}',
  'txCards.transfers.idAmount': 'ID {id} × {amount}',
  'txCards.transfers.tokenOf': '代币：{token}',

  // Transaction not found card.
  'txCards.notFound.title': '未找到交易',
  'txCards.notFound.lead': '{chain} 上没有已知的此哈希对应的交易。这通常意味着以下三种情况之一：',
  'txCards.notFound.pendingLead': '仍在等待确认。',
  'txCards.notFound.pendingBody':
    '{lead}交易已广播但尚未被打包，或本浏览器的索引器还没读到它所在的区块。请稍等片刻，然后{retry}。',
  'txCards.notFound.tryAgain': '重试',
  'txCards.notFound.networkLead': '不同的网络。',
  'txCards.notFound.networkBody':
    '{lead}交易哈希只存在于签名它的那条链上。请使用上方的链选择器{recheck}，或{link}。',
  'txCards.notFound.recheck': '，在 {chains} 上重新检查此哈希',
  'txCards.notFound.chainJoin': '{first}、{second}',
  'txCards.notFound.searchLink': '跨链搜索',
  'txCards.notFound.reorgedLead': '已被重组出局。',
  'txCards.notFound.reorgedBody':
    '{lead}这笔交易曾被确认，但所在区块在链重组中被孤立。如果你知道它的区块号，请打开{link}，查看该区块是否仍包含它。',
  'txCards.notFound.blockListLink': '区块列表',
};
