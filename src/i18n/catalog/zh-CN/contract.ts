import type { ContractMessages } from '../en/contract';

export const contract: { [K in keyof ContractMessages]: string } = {
  'contract.title': '合约源代码',
  'contract.loading': '正在加载合约信息…',
  'contract.invalidTarget': '无效的合约地址或链 ID',
  'contract.errorPrefix': '错误：',
  'contract.cacheCleared': '缓存已清除——正在重新加载源代码',
  'contract.clearCacheFailed': '清除缓存失败——浏览器 API 不可达或返回了错误。',

  // 信息卡片。
  'contract.info.title': '合约信息',
  'contract.info.refreshing': '正在刷新…',
  'contract.info.forceRefresh': '↻ 强制刷新',
  'contract.info.conflict':
    '实现合约冲突——链上代理信号对该合约的实现合约指向不一致。不要信任单一来源；该代理可能已损坏或被伪造。',
  'contract.info.unknown': '未知',
  'contract.info.evmVersion': '（EVM：{evm}）',
  'contract.info.enabled': '已启用',
  'contract.info.disabled': '已禁用',
  'contract.info.optimizationRuns': '（{runs} 次运行）',
  'contract.info.gasNotRecorded': '索引器未记录创建 gas',
  'contract.info.verifiedAtSourcify': '在 Sourcify 验证 ↗',
  'contract.info.hideVerification': '隐藏在页内验证',
  'contract.info.showVerification': '在此页面验证',
  'contract.info.verifiedHint': '已在那边验证？上方的 ↻ 强制刷新会立即拉取结果',
  'contract.info.hideLocalTrust': '隐藏本地信任面板',
  'contract.info.manageLocalTrust': '管理本地信任标记',
  'contract.info.localTrustHint': '本地粘贴的标注——可在此页面管理或移除',

  'contract.field.contractName': '合约名称',
  'contract.field.verificationStatus': '验证状态',
  'contract.field.verifyThis': '验证此合约',
  'contract.field.localTrustMark': '本地信任标记',
  'contract.field.verificationSource': '验证来源',
  'contract.field.compilerVersion': '编译器版本',
  'contract.field.optimization': '优化',
  'contract.field.proxyType': '代理类型',
  'contract.field.facets': '分面',
  'contract.field.implementation': '实现合约',
  'contract.field.creationTransaction': '创建交易',
  'contract.field.creationBlock': '创建区块',
  'contract.field.creator': '创建者',
  'contract.field.creationTime': '创建时间',
  'contract.field.gasUsed': '已用 gas',
  'contract.field.creationInfo': '创建信息',

  'contract.verificationStatus.verified': '已验证',
  'contract.verificationStatus.partial': '部分验证',
  'contract.verificationStatus.unverified': '未验证',

  // 验证来源。
  'contract.source.sourcify.label': 'Sourcify——独立验证',
  'contract.source.sourcify.title':
    '源代码由 Sourcify 验证服务（verify.sourcify.dev）独立匹配',
  'contract.source.blockscan.label': 'Blockscan——第三方源代码缓存',
  'contract.source.blockscan.title':
    '源代码来自 Blockscan 的跨浏览器缓存（vscode.blockscan.com）——未经独立验证',
  'contract.source.manual.label': '手动（本地信任）',
  'contract.source.manual.title':
    'ABI/源代码在本地粘贴并存储在本浏览器的数据库中——本地信任标注，并非密码学验证',
  'contract.source.localCompile.label': '本地编译——字节码匹配',
  'contract.source.localCompile.title':
    '源代码使用官方 solc 构建在本地重新编译，并与链上运行时字节码匹配（仅 metadata 哈希不同也被容忍并如实报告）',
  'contract.source.artifact.label': '构建产物——字节码匹配',
  'contract.source.artifact.title':
    '源代码从本地 Foundry/Hardhat 构建产物（ARTIFACT_DIRS）自动匹配：使用官方 solc 构建重新编译并与链上运行时字节码匹配——无需粘贴',

  // 代理类型显示标签。
  'contract.proxyType.transparent': 'EIP-1967 透明代理',
  'contract.proxyType.uups': 'UUPS 代理',
  'contract.proxyType.beacon': '信标代理',
  'contract.proxyType.minimal': '最小代理',
  'contract.proxyType.zeppelinos': 'ZeppelinOS 代理',
  'contract.proxyType.gnosisSafe': 'Gnosis Safe 代理',
  'contract.proxyType.diamond': 'Diamond（EIP-2535）代理',
  'contract.proxyType.eip1167': 'EIP-1167 克隆代理',
  'contract.proxyType.eip7702': 'EIP-7702 委托',
  'contract.proxyType.unknown': '未知代理',
  'contract.proxyType.custom': '{type} 代理',

  // 代理检测卡片。
  'contract.proxy.title': '代理检测',
  'contract.proxy.conflict':
    '实现合约冲突——链上信号对该代理的实现合约指向不一致。不要信任单一来源；该代理可能已损坏或被伪造。',
  'contract.proxy.field.proxyKind': '代理类型',
  'contract.proxy.inferred': '推断',
  'contract.proxy.inferredSuffix': '（推断）',
  'contract.proxy.notResolved': '未解析',
  'contract.proxy.field.detectedVia': '检测途径',
  'contract.proxy.footnote': '链上检测途径：{via}——并非已验证的源代码数据。',
  'contract.proxy.footnoteInferred': '链上检测途径：{via}（推断）——并非已验证的源代码数据。',
  'contract.proxy.footnoteConflict': '链上信号冲突——并非已验证的源代码数据。',
  'contract.proxy.kind.eip1967': 'EIP-1967 代理',
  'contract.proxy.kind.eip1822': 'EIP-1822 代理',
  'contract.proxy.kind.beacon': '信标（EIP-1967）代理',
  'contract.proxy.kind.eip1167': '最小（EIP-1167）代理',
  'contract.proxy.kind.zeppelinos': 'ZeppelinOS 代理',
  'contract.proxy.kind.gnosisSafe': 'Gnosis Safe 代理',
  'contract.proxy.kind.implementationGetter': '实现 getter 代理',
  'contract.proxy.kind.diamond': 'Diamond（EIP-2535）代理',
  'contract.proxy.kind.eip7702': 'EIP-7702 委托账户',
  'contract.proxy.via.bytecode': '运行时字节码模式',
  'contract.proxy.via.storageSlot': '实现合约存储槽',
  'contract.proxy.via.beaconSlot': '信标存储槽 + 调用信标的 implementation()',
  'contract.proxy.via.getter': '调用 implementation() / masterCopy() getter',
  'contract.proxy.via.loupe': '调用 facetAddresses() loupe',
  'contract.proxy.via.slotZero': '存储槽 0 回退',

  // 标签栏。
  'contract.tab.source': '源代码',
  'contract.tab.abi': 'ABI',
  'contract.tab.events': '事件',
  'contract.tab.eventsWithCount': '事件（{count}）',
  'contract.tab.storage': '存储',
  'contract.tab.interact': '交互',
  'contract.tab.customAbi': '自定义 ABI',
  'contract.tab.customAbiActiveTitle': 'ABI 视图正在使用你粘贴的自定义 ABI',
  'contract.tab.customAbiShadowedTitle':
    '你粘贴的自定义 ABI 已保存，但存在已验证源代码时不会使用',
  'contract.tab.clearCustomAbi': '清除自定义 ABI',
  'contract.tab.view': '查看：',
  'contract.tab.viewProxy': '代理',
  'contract.tab.viewImplementation': '实现合约',

  // 标签页面板。
  'contract.tab.pasteAbiToUnlock': '粘贴 ABI 以解锁此标签页',
  'contract.tab.implUnverifiedAbi':
    '实现合约未验证——请粘贴其 ABI，或切换到代理视图以使用代理自身的 ABI。',
  'contract.tab.noAbiAvailable':
    '此合约没有可用的 ABI。使用标签栏下方的自定义 ABI 面板粘贴一个。',
  'contract.tab.implSource': '实现合约源代码（{name}）',
  'contract.tab.proxySource': '代理合约源代码',
  'contract.tab.sourceCode': '源代码',
  'contract.tab.noSourceCode': '没有可用的源代码',
  'contract.tab.implAbi': '实现合约 ABI（{name}）',
  'contract.tab.proxyAbi': '代理合约 ABI',
  'contract.tab.contractAbi': '合约 ABI',
  'contract.tab.customAbiProvenance': '自定义 ABI（此浏览器）',
  'contract.tab.noAbiScreen': '没有可用的 ABI',
  'contract.tab.pasteEventsAbi': '粘贴包含事件定义的 ABI',
  'contract.tab.implUnverifiedEvents':
    '实现合约未验证——请粘贴包含事件定义的 ABI，或切换到代理视图以使用代理自身的 ABI。',
  'contract.tab.noAbiEvents':
    '此合约没有可用的 ABI。使用标签栏下方的自定义 ABI 面板粘贴包含事件定义的 ABI 以解码和筛选事件。',
  'contract.tab.noEventDefinitions':
    '当前 ABI 没有事件定义。粘贴包含事件定义的 ABI 以解码和筛选事件。',

  // 页面状态。
  'contract.unlock.switchToProxy': '切换到代理视图',
  'contract.unlock.openCustomAbi': '打开自定义 ABI 面板',
  'contract.notAContract.title': '此地址在此链上不是合约',
  'contract.notAContract.address': '地址',
  'contract.notAContract.addressType': '地址类型',
  'contract.notAContract.notContract': '不是合约',
  'contract.notAContract.nextStep': '下一步',
  'contract.notAContract.viewAsAddress': '以地址页面查看 →',
  'contract.notAContract.caveat':
    '此地址没有链上代码——它是一个外部账户（EOA），或此链上未部署合约。',

  // 提示。
  'contract.notice.shadowed':
    '此合约现已在服务端验证——你粘贴的自定义 ABI 不再使用。',
  'contract.notice.clearCustomAbi': '清除自定义 ABI',
  'contract.notice.keep': '保留',
  'contract.notice.diamond':
    'Diamond 代理——{count} 个分面。下方的源代码、ABI、事件与存储仅显示 facet[0]；交互标签页会合并每个分面的 ABI。',

  // 在 IDE 中打开。
  'contract.ide.openIn': '在 {ide} 中打开',
  'contract.ide.openInMenu': '在 IDE 中打开 ▾',
  'contract.ide.opening': '正在打开...',
  'contract.ide.opened': '已打开！',
  'contract.ide.failed': '在 IDE 中打开失败。请检查你的 IDE 是否正在运行。',
  'contract.ide.failedWithMessage': '在 IDE 中打开失败：{message}',
  'contract.ide.adminTokenRequired':
    '在 IDE 中打开失败：需要管理员令牌——请通过 ⚙️ RPC → 管理员令牌 设置。服务器必须配置 ADMIN_TOKEN。',

  // 验证共享错误。
  'contract.verify.apiUnreachable':
    '浏览器 API 不可达——请启动后端（或在 ⚙ RPC 设置中修正其地址）后重试。',

  // 推断 ABI hook。
  'contract.inferred.noBytecode': '此地址未找到字节码',
  'contract.inferred.unknownError': '未知错误',

  // 覆盖度详情。
  'contract.coverage.source.failed':
    '源代码与 ABI：验证查询失败——浏览器 API 不可达或出错',
  'contract.coverage.source.loading': '源代码与 ABI：正在加载验证状态…',
  'contract.coverage.source.verified':
    '源代码与 ABI：已验证——缓存的验证产物（索引后不可变）',
  'contract.coverage.source.partial': '源代码与 ABI：部分验证——缓存的产物（索引后不可变）',
  'contract.coverage.source.unverified':
    '源代码与 ABI：未验证——没有服务端源代码或 ABI；请在下方粘贴自定义 ABI，或在 Sourcify 验证（信息卡片中有链接）',
  'contract.coverage.source.unknown': '源代码与 ABI：验证状态未知',
  'contract.coverage.events':
    '事件：你的本地事件索引（DuckDB）——覆盖度仅限于已配置的索引范围；事件标签页显示实时覆盖度条',
  'contract.coverage.storage.cached':
    '存储布局：服务端已缓存——已验证布局或字节码推断；在存储标签页打开',
  'contract.coverage.storage.failed': '存储布局：不可用——查询失败（见存储标签页）',
  'contract.coverage.storage.loading': '存储布局：加载中…',
  'contract.coverage.storage.inferred':
    '存储布局：由字节码推断（未验证合约）——名称与类型为尽力推断，并非已验证产物',
  'contract.coverage.storage.artifact': '存储布局：缓存的验证产物（索引后不可变）',
  'contract.coverage.storage.missing': '存储布局：此合约不可用',

  // RPC 函数错误卡片。
  'contract.rpcError.title': 'RPC 调用失败',
  'contract.rpcError.content': '{fn} 在 {chain} 上失败。',
  'contract.rpcError.chainInfo': '{chain}（链 ID：{id}）',
  'contract.rpcError.details': '错误详情：',
  'contract.rpcError.possibleSolutions': '💡 可能的解决方案：',
  'contract.rpcError.configureRpc': '配置 {chain} RPC',
  'contract.rpcError.fn.getContractCreationInfo': '合约创建查询',
  'contract.rpcError.fn.getEvents': '事件日志查询',
  'contract.rpcError.fn.getStorageAt': '存储槽查询',
  'contract.rpcError.suggestion.creation.1': '当前 RPC 节点可能不支持历史状态查询',
  'contract.rpcError.suggestion.creation.2': '考虑配置归档模式的 RPC 节点',
  'contract.rpcError.suggestion.creation.3': '尝试使用 Alchemy 或 Infura 等服务商的 RPC',
  'contract.rpcError.suggestion.creation.4': '部分免费 RPC 节点限制访问历史数据',
  'contract.rpcError.suggestion.events.1': '当前 RPC 节点可能限制事件查询的区块范围',
  'contract.rpcError.suggestion.events.2': '减小查询的区块范围，或配置能力更强的 RPC 节点',
  'contract.rpcError.suggestion.events.3': '部分 RPC 节点将单次查询限制在 1000 个区块',
  'contract.rpcError.suggestion.events.4': '配置支持大范围查询的 RPC 节点',
  'contract.rpcError.suggestion.storage.1': '当前 RPC 节点可能不支持存储槽查询',
  'contract.rpcError.suggestion.storage.2':
    '代理合约检测需要支持 eth_getStorageAt 的 RPC 节点',
  'contract.rpcError.suggestion.storage.3': '使用全节点或专业 RPC 服务',
  'contract.rpcError.suggestion.default.1': '当前 RPC 节点可能存在能力限制',
  'contract.rpcError.suggestion.default.2': '考虑配置更稳定、功能更完整的 RPC 节点',
  'contract.rpcError.suggestion.default.3': '尝试保留多个 RPC 节点作为回退',
};
