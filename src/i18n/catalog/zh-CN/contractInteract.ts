import type { ContractInteractMessages } from '../en/contractInteract';

export const contractInteract: { [K in keyof ContractInteractMessages]: string } = {
  'contractInteract.title': '合约交互',
  'contractInteract.title.readProxy': '以代理身份读取',
  'contractInteract.title.readProxyWithImpl': '以代理身份读取（{impl}）',
  'contractInteract.title.writeProxy': '以代理身份写入',
  'contractInteract.title.writeProxyWithImpl': '以代理身份写入（{impl}）',
  'contractInteract.loading': '正在加载合约函数…',
  'contractInteract.unknownError': '未知错误',
  'contractInteract.abiUnavailable': '合约 ABI 不可用',
  'contractInteract.blocks.invalid': '请输入区块编号',
  'contractInteract.noMatch': '没有函数匹配当前筛选条件',
  'contractInteract.devAccountsError': '无法加载开发节点的账户，因此隐藏了“通过节点发送”：{error}',

  'contractInteract.inferred.loading': '无已验证 ABI——正在读取合约字节码以推断其函数…',
  'contractInteract.inferred.guessing': '正在从字节码推断 ABI…',
  'contractInteract.inferred.noFunctions': '字节码中未找到任何函数',
  'contractInteract.inferred.emptyAbi': '推断出的 ABI 为空',
  'contractInteract.inferred.failedWithHint':
    '无法从字节码推断函数：{reason}。请在页面上方粘贴 ABI 以解锁完整交互界面。',
  'contractInteract.inferred.failed': '无法从字节码推断函数：{reason}。',
  'contractInteract.inferred.revokeOnly':
    '合约 ABI 不可用——此处仅提供上方的撤销操作。请在标签栏下方粘贴 ABI 以解锁完整交互界面。',

  'contractInteract.proxy.own': '正在与代理合约本身交互（管理函数）。',
  'contractInteract.proxy.diamond': '正在通过钻石代理地址交互——函数列表合并了所有 facet 的 ABI。',
  'contractInteract.proxy.impl': '正在通过代理地址与实现合约交互。',
  'contractInteract.proxy.implementationLabel': '实现合约：{address}',
  'contractInteract.facets.unavailable': '以下 facet 的 ABI 不可用：{list}——不提供这些 facet 的函数。',
  'contractInteract.facets.skipped': '保留首个 facet 的共享函数签名：{list}。',

  'contractInteract.guessed.lead': 'ABI 由字节码推断',
  'contractInteract.guessed.banner':
    '{strong}——此合约未验证。函数选择器、参数类型与状态可变性均从其字节码（evmole）与公开签名查询推断而来；名称与类型可能有误，返回值以原始十六进制显示。',
  'contractInteract.guessed.resolved':
    '{total} 个选择器中有 {resolved} 个通过签名查询解析出名称。请在上方粘贴 ABI 以获得精确接口。',
  'contractInteract.guessed.riskNone':
    '推断 ABI 的风险扫描：未发现 mint、pause、blacklist、upgrade、ownership 或 fee-control 函数名——仅静态名称扫描，并非审计；需解析出名称才会匹配。',
  'contractInteract.guessed.riskHeading': '推断 ABI 的风险扫描（静态名称扫描——并非审计）：',
  'contractInteract.guessed.writeRisk':
    '写入函数被推断为会改变状态。使用推断 ABI 构造并发送交易存在风险：推断出的签名、参数类型或可变性可能有误。',

  'contractInteract.filter.type': '类型：',
  'contractInteract.filter.all': '全部',
  'contractInteract.filter.read': '读取',
  'contractInteract.filter.write': '写入',
  'contractInteract.filter.name': '名称：',
  'contractInteract.filter.namePlaceholder': '按名称筛选…',
  'contractInteract.filter.block': '区块：',
  'contractInteract.filter.blockPlaceholder': '最新',
  'contractInteract.filter.blockAria': '区块编号覆盖',
  'contractInteract.filter.reset': '重置',
  'contractInteract.wallet.introNoWallet': '写入函数仅进行模拟。要执行交易，请使用 Web3 钱包。',
  'contractInteract.wallet.introWithWallet':
    '写入函数在本地模拟——也可从下方用钱包发送。此浏览器从不接触你的私钥。',
  'contractInteract.wallet.rejectedStayed': '已在钱包中拒绝——钱包仍停留在 {chain}。',
  'contractInteract.wallet.unknownChain':
    '此钱包不识别该链——请在钱包中添加 chainId {chainId} 后重试。',
  'contractInteract.wallet.switched': '钱包已切换至 {chain}。',
  'contractInteract.wallet.noAccounts': '钱包中没有可用账户',

  'contractInteract.revoke.title': '撤销授权',
  'contractInteract.revoke.unavailableBody':
    '此撤销链接未描述可撤销的授权，因此未预填任何内容。请重新扫描地址页的授权卡片并使用其撤销操作，或在 revoke.cash 上管理授权。',
  'contractInteract.revoke.heading': '撤销 {kind} 授权',
  'contractInteract.revoke.standardAbiNote':
    '使用标准 {kind} ABI——而非此合约的已验证 ABI。非标准代币的行为可能不同；发送前请先确认。',
  'contractInteract.revoke.verifiedAbiNote': '函数取自该合约的已验证 ABI。',
  'contractInteract.revoke.summaryErc20':
    'approve({spender}, 0) 将该花费者的额度置零——标准 ERC-20 撤销操作。',
  'contractInteract.revoke.summaryErc721':
    'approve({zeroAddress}, {tokenId}) 仅清除代币 #{tokenId} 的授权——其他代币与操作员授权保持不变。',
  'contractInteract.revoke.summaryErc1155':
    'setApprovalForAll({spender}, false) 撤销该操作员访问此合约所有代币 ID 的权限。',

  'contractInteract.readAll.title': '读取全部 getter',
  'contractInteract.readAll.hint.one':
    '{count} 个零参数读取函数——一次 Multicall3 aggregate3 请求；某个 getter 失败不会阻塞其他 getter。',
  'contractInteract.readAll.hint.other':
    '{count} 个零参数读取函数——一次 Multicall3 aggregate3 请求；某个 getter 失败不会阻塞其他 getter。',
  'contractInteract.readAll.reading.one': '正在读取 {count} 个 getter…',
  'contractInteract.readAll.reading.other': '正在读取 {count} 个 getter…',
  'contractInteract.readAll.button': '读取全部 getter（{count}）',
  'contractInteract.readAll.failed': '全部读取失败：{message}',
  'contractInteract.readAll.modeNoNode': '读取未到达节点',
  'contractInteract.readAll.modeMulticall.one': '通过 {count} 次 Multicall3 请求读取（aggregate3）',
  'contractInteract.readAll.modeMulticall.other': '通过 {count} 次 Multicall3 请求读取（aggregate3）',
  'contractInteract.readAll.modeIndividual.one': 'Multicall3 不可用——改为单独执行 {count} 次 RPC 调用读取',
  'contractInteract.readAll.modeIndividual.other':
    'Multicall3 不可用——改为单独执行 {count} 次 RPC 调用读取',
  'contractInteract.readAll.metaBlock': '{mode}，区块 {block}',
  'contractInteract.readAll.metaFailed': '{mode}，区块 {block} · {failed} 个失败',
  'contractInteract.readAll.stale':
    '结果为区块 {doneBlock} 的数据——点击“读取全部 getter”以刷新至区块 {currentBlock}。',

  'contractInteract.customAbi.title': '使用自定义 ABI',
  'contractInteract.customAbi.active': '已启用',
  'contractInteract.customAbi.unlockImpl':
    '实现合约未验证，因此验证服务无法提供其 ABI。在此粘贴实现合约的 ABI 可解锁 ABI、事件与交互视图，或切换至代理视图以使用代理自身的 ABI。粘贴 ABI 并不会验证合约，也不会与其他用户共享。',
  'contractInteract.customAbi.unlockNoAbi':
    '验证服务无法为此合约提供 ABI。粘贴合约 ABI（JSON 数组）可解锁 ABI、事件与交互视图。它会按链与地址保存在此浏览器中并跨会话保留。粘贴 ABI 并不会验证合约，也不会与其他用户共享。',
  'contractInteract.customAbi.jsonAria': '自定义 ABI JSON',
  'contractInteract.customAbi.validate': '校验',
  'contractInteract.customAbi.apply': '应用',
  'contractInteract.customAbi.clear': '清除',
  'contractInteract.customAbi.copy': '复制 ABI',
  'contractInteract.customAbi.copied': '已复制！',
  'contractInteract.customAbi.shapeError': 'ABI 必须是条目为对象且包含字符串 "type" 字段的 JSON 数组',
  'contractInteract.customAbi.invalidJson': 'JSON 无效：{error}',
  'contractInteract.customAbi.valid.one': '有效 ABI：{count} 个条目',
  'contractInteract.customAbi.valid.other': '有效 ABI：{count} 个条目',
  'contractInteract.customAbi.ignored.one': '（忽略 {count} 个 constructor/fallback/receive 条目）',
  'contractInteract.customAbi.ignored.other': '（忽略 {count} 个 constructor/fallback/receive 条目）',

  'contractInteract.abiList.category.all': '全部',
  'contractInteract.abiList.category.read': '读取',
  'contractInteract.abiList.category.write': '写入',
  'contractInteract.abiList.category.event': '事件',
  'contractInteract.abiList.category.error': '错误',
  'contractInteract.abiList.category.misc': '其他',
  'contractInteract.abiList.categoryCount': '{category}（{count}）',
  'contractInteract.abiList.list': '列表',
  'contractInteract.abiList.rawJson': '原始 JSON',
  'contractInteract.abiList.filterAria': '按名称或类型筛选 ABI 条目',
  'contractInteract.abiList.filterPlaceholder': '按名称或类型筛选…',
  'contractInteract.abiList.selectAll': '全选',
  'contractInteract.abiList.clear': '清除',
  'contractInteract.abiList.noMatches': '没有匹配的条目',
  'contractInteract.abiList.copySelected': '复制所选（{count}）',
  'contractInteract.abiList.includesErrors.one': '始终包含 {count} 个错误定义，以便解码 revert',
  'contractInteract.abiList.includesErrors.other': '始终包含 {count} 个错误定义，以便解码 revert',

  'contractInteract.form.contractAddressUnavailable': '合约地址不可用',
  'contractInteract.form.invalidNativeAmount': '无效的 {symbol} 数量',
  'contractInteract.form.noDefaultRpc': '此链没有已知的默认 RPC URL',
  'contractInteract.form.invalidAddress': '地址无效',
  'contractInteract.form.optionalPlaceholder': '可选——留空则省略',
  'contractInteract.form.enterType': '输入 {type}',
  'contractInteract.form.valueLabel': '价值（{symbol}）',
  'contractInteract.form.weiHint': '= {wei} wei',
  'contractInteract.form.fromLabel': '发送方地址（可选）',
  'contractInteract.form.stateOverrides': '状态覆盖（高级）',
  'contractInteract.form.overrideMap': '覆盖映射（JSON）',
  'contractInteract.form.stateOverrideNote':
    '仅应用于模拟的 eth_call——绝不会附加到钱包发送、绝不会广播、绝不会持久化。',
  'contractInteract.form.guessedWriteWarning':
    '推断 ABI——此函数的签名与状态可变性由字节码推断而来。发送交易前请确认其实际行为。',
  'contractInteract.form.query': '查询',
  'contractInteract.form.simulate': '模拟',
  'contractInteract.form.sending': '发送中…',
  'contractInteract.form.walletSendTitle':
    '从钱包广播此调用（eth_sendTransaction）——钱包会估算 gas 并请求确认',
  'contractInteract.form.sendWithWallet': '用钱包发送',
  'contractInteract.form.devAccountAria': '用于发送的开发节点账户',
  'contractInteract.form.devSendTitle':
    '从所选节点账户发送此调用——由开发节点签名，无需注入钱包',
  'contractInteract.form.sendViaNode': '通过节点发送',
  'contractInteract.form.castTitle':
    '复制可运行的 foundry cast 命令——使用该链默认公共 RPC；如遇限流请替换为自有端点',
  'contractInteract.form.calldataTitle': '复制此调用的 ABI 编码 calldata（0x…）',
  'contractInteract.form.viemTitle':
    '复制此调用的可运行 viem TypeScript 代码片段——内嵌 abi（含错误条目）与链的 rpc url',
  'contractInteract.form.copyCast': '复制为 cast',
  'contractInteract.form.copyCalldata': '复制 calldata',
  'contractInteract.form.copyViem': '复制为 viem',
  'contractInteract.form.walletNote': '从你的钱包发送；此浏览器从不接触你的私钥。',
  'contractInteract.form.devNote':
    '从节点账户发送——解锁或模拟的账户由开发节点本身签名，因此无需注入钱包。',
  'contractInteract.form.walletRejectedNote': '已在钱包中拒绝',
  'contractInteract.form.sentBroadcast': '已发送——交易已广播：',
  'contractInteract.form.walletSendError': '钱包发送错误：',
  'contractInteract.form.sentViaNode': '已通过节点发送——交易已广播：',
  'contractInteract.form.devSendError': '开发节点发送错误：',
  'contractInteract.form.result': '结果：',
  'contractInteract.form.simulatedTag': '已模拟——未发送',
  'contractInteract.form.guessedRawNote': '推断 ABI 没有输出类型——返回数据为原始十六进制。',
  'contractInteract.form.error': '错误：',
  'contractInteract.form.guessedChip': '推断',

  'contractInteract.stateOverride.invalidJson': 'stateOverride：JSON 无效（{reason}）',
  'contractInteract.stateOverride.combineConflict':
    '{address}.state：不能在同一地址上同时使用 state 与 stateDiff',
  'contractInteract.stateOverride.empty': 'stateOverride：空对象——不会发送任何覆盖',

  // 参数解析 / 编码错误（paramParsing、cast/viem/guessed 构建器）。
  'contractInteract.arg.label': '参数 {index}',
  'contractInteract.arg.required': '{label}：必填',
  'contractInteract.arg.withLabel': '{label}：{error}',
  'contractInteract.arg.missingValue': '缺少参数值',
  'contractInteract.arg.invalidArguments': '参数无效',
  'contractInteract.arg.unsupportedArrayType': '{label}：不支持的类型 \'{type}\'',
  'contractInteract.arg.expectedItems': '{label}：应为 {count} 项，实际为 {got} 项',
  'contractInteract.arg.expectedTupleValues':
    '{label}：应为 {count} 个元组值，实际为 {got} 个',
  'contractInteract.arg.invalidBool': 'bool 无效——请使用 true 或 false',
  'contractInteract.arg.invalidHex': '{type} 无效——应为 0x 前缀的十六进制',
  'contractInteract.arg.invalidBytesOdd': 'bytes 无效——十六进制长度为奇数',
  'contractInteract.arg.invalidHexDigits': '{type} 无效——应为 {expected} 位十六进制',
  'contractInteract.arg.invalidInteger': '{type} 无效——应为整数',
  'contractInteract.arg.outOfRange': '值超出 {type} 的范围',
  'contractInteract.arg.malformedMissingClosing': '列表格式错误——缺少右括号',
  'contractInteract.arg.malformedUnbalanced': '列表格式错误——括号或引号不匹配',
  'contractInteract.arg.cannotEncodeCalldata': '无法编码 calldata：{message}',
  'contractInteract.arg.invalidSelector': '无效的函数选择器',

  // 状态覆盖结构校验（util/stateOverride）。
  'contractInteract.stateOverride.detail.mapShape':
    '{address}.{field}：必须是映射 32 字节槽位十六进制到 32 字节值十六进制的对象',
  'contractInteract.stateOverride.detail.tooManySlots':
    '{address}.{field}：槽位过多（最多 {max} 个）',
  'contractInteract.stateOverride.detail.badSlotKey':
    '{address}.{field}：槽位键 {preview} 不是 32 字节十六进制值',
  'contractInteract.stateOverride.detail.badSlotValue':
    '{address}.{field}[{slot}]：值必须是 32 字节十六进制值',
  'contractInteract.stateOverride.detail.rootShape':
    'stateOverride：必须是按地址为键的对象',
  'contractInteract.stateOverride.detail.tooManyAddresses':
    'stateOverride：地址过多（最多 {max} 个）',
  'contractInteract.stateOverride.detail.badAddress':
    'stateOverride：地址键 {preview} 不是有效的十六进制地址',
  'contractInteract.stateOverride.detail.entryShape': '{address}：必须是对象',
  'contractInteract.stateOverride.detail.badQuantity':
    '{address}.{field}：必须是十六进制数量，如 0x1（无前导零）',
  'contractInteract.stateOverride.detail.badCode':
    '{address}.code：必须是至少一字节的偶数长度十六进制字节码',
  'contractInteract.stateOverride.detail.unknownField':
    '{address}.{field}：未知字段（应为 balance、nonce、code、state 或 stateDiff）',
  'contractInteract.stateOverride.detail.emptyEntry':
    '{address}：至少需要一个覆盖字段',

  // 读取全部 getter 的失败原因。
  'contractInteract.readAll.reason.errorNoReason': '错误（无原因）',
  'contractInteract.readAll.reason.revertedNoReason': '已回滚（无原因）',
  'contractInteract.readAll.reason.revertedHex': '已回滚：{hex}',
  'contractInteract.readAll.reason.cannotDecode': '无法解码返回数据：{message}',
  'contractInteract.readAll.reason.invalidSelector': '无法编码调用：无效选择器 {selector}',
  'contractInteract.readAll.reason.cannotEncode': '无法编码调用：{message}',
};
