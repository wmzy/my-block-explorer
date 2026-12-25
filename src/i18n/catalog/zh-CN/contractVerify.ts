import type { ContractVerifyMessages } from '../en/contractVerify';

export const contractVerify: { [K in keyof ContractVerifyMessages]: string } = {
  'contractVerify.requestFailed': '验证请求失败。',
  'contractVerify.tryAgainSoon': '{message} 请稍后重试。',
  'contractVerify.removeFileAria': '移除 {name}',
  'contractVerify.unknown': '未知',

  // Sourcify 验证面板。
  'contractVerify.sourcify.intro':
    '选择合约的 metadata.json（来自构建产物）及其引用的 Solidity 源文件——即 Sourcify 官方验证器所需的同一套文件包。提交会经本浏览器后端转发，成功后会刷新此处的源代码。',
  'contractVerify.sourcify.filesAria': '验证文件',
  'contractVerify.sourcify.readingFiles': '正在读取文件…',
  'contractVerify.sourcify.metadataRequired':
    '缺少 metadata.json——请在提交前添加它（及其引用的源文件）。',
  'contractVerify.sourcify.tooMany': '文件过多——上限为 {max} 个。',
  'contractVerify.sourcify.tooBig': '所选文件总计 {total}——上限为 2 MB。',
  'contractVerify.sourcify.submitting': '正在验证…',
  'contractVerify.sourcify.submit': '通过 Sourcify 验证',
  'contractVerify.sourcify.verified': '已验证（{status}）——源代码已刷新',
  'contractVerify.sourcify.unsupportedChain': 'Sourcify 不支持此链：{message}',
  'contractVerify.sourcify.chainNotSupported': '不支持此链',
  'contractVerify.sourcify.refused': 'Sourcify 拒绝了本次验证。',

  // 手动（本地信任）验证面板。
  'contractVerify.manual.abiRequired': '请粘贴合约 ABI（JSON 数组）。',
  'contractVerify.manual.abiNotArray': 'ABI 必须是 JSON 数组——对象或裸值都不行。',
  'contractVerify.manual.abiEmpty': 'ABI 数组为空——至少需要一个条目。',
  'contractVerify.manual.abiInvalidJson': 'JSON 无效——ABI 必须能解析为 JSON 数组。',
  'contractVerify.manual.requestFailed': '请求失败。',
  'contractVerify.manual.markNotFound':
    '未找到手动标记——该合约可能已被重新验证，或标记已被移除。',
  'contractVerify.manual.savedNotice': '本地信任标记已保存——下方源代码现已反映此标记。',
  'contractVerify.manual.notConfirmed': '后端未确认手动标记——正在刷新以查看实际状态。',
  'contractVerify.manual.removedNotice':
    '本地信任标记已移除——除非远程验证器覆盖，否则该合约重新变为未验证。',
  'contractVerify.manual.markedIntro':
    '此合约带有{mark}：ABI（及可选源代码）在本地粘贴并存储在本浏览器的数据库中。它是本地信任标注，{notCrypto}——未与链上字节码做任何比对。该标记仅存在于本浏览器的数据库中；除非你的服务器被共享，否则不会共享到任何地方。移除后重新粘贴即可更改存储的内容。',
  'contractVerify.manual.markPhrase': '手动验证标记',
  'contractVerify.manual.notCryptographic': '并非密码学验证',
  'contractVerify.manual.supersededNote':
    '如果 Sourcify 之后验证了此合约，下次获取时将以密码学验证结果取代本地标记。',
  'contractVerify.manual.removing': '正在移除…',
  'contractVerify.manual.remove': '移除本地信任标记',
  'contractVerify.manual.unmarkedIntro':
    '对于远程验证器无法覆盖的合约（anvil、Hardhat、私有部署）：粘贴 ABI 将此合约标记为{trusted}。这是本地信任标注，{notCrypto}——不会与链上字节码做任何比对。它存储在本浏览器的数据库中，除非你的服务器被共享，否则不会共享到任何地方。',
  'contractVerify.manual.trustedLocally': '本地信任',
  'contractVerify.manual.abiLabel': 'ABI（JSON 数组，必填）',
  'contractVerify.manual.abiOk': 'ABI 可解析为非空 JSON 数组。',
  'contractVerify.manual.nameLabel': '合约名称（可选）',
  'contractVerify.manual.sourceLabel': '源代码（可选）',
  'contractVerify.manual.saving': '正在保存…',
  'contractVerify.manual.submit': '标记为本地信任',

  // 编译验证面板。
  'contractVerify.compile.intro':
    '通过本地编译验证：后端从 binaries.soliditylang.org 下载所选的 solc 构建（缓存在 data/solc-cache 下——每个版本仅首次需要联网），重新编译你的输入，并将运行时字节码与本链自身的 RPC 进行比对。适用于 Sourcify 未覆盖的私有链；仅 metadata 哈希不同仍算匹配并会如实报告。',
  'contractVerify.compile.jsonMustBeObject':
    '输入必须是 JSON 对象（Standard JSON 输入或 Hardhat build-info 文件）。',
  'contractVerify.compile.jsonInvalid':
    'JSON 无效——请粘贴 Standard JSON 输入对象（或原样粘贴 Hardhat build-info 文件）。',
  'contractVerify.compile.artifactNotJson':
    '该文件不是有效的 JSON——请选择 Foundry out/<Contract>.json 构建产物或 Hardhat build-info 文件。',
  'contractVerify.compile.artifactNeither':
    '该文件既不是 Foundry out/<Contract>.json 构建产物（含 abi、deployedBytecode 与 metadata），也不是 Hardhat build-info 文件（含 input 与 solcVersion）。',
  'contractVerify.compile.artifactIncomplete':
    '已识别 Foundry 构建产物，但其 metadata 不完整（需要 compiler.version、settings 与 sources）——请用 forge build 重新构建，并再次选择 out/<Contract>.json。',
  'contractVerify.compile.compilerVersionLabel': '编译器版本',
  'contractVerify.compile.compilerLoading': '正在加载编译器版本…',
  'contractVerify.compile.compilerNone': '没有可用的编译器版本',
  'contractVerify.compile.compilerSelect': '选择一个版本',
  'contractVerify.compile.prerelease': '预发布版',
  'contractVerify.compile.compilerListUnavailable': '编译器列表不可用。',
  'contractVerify.compile.preselectedHint':
    '已根据粘贴构建的编译器（{version}）预选——如果链上代码由其它版本构建，请更改。',
  'contractVerify.compile.listUnavailableHint': '{message}——编译验证依赖它。',
  'contractVerify.compile.artifactBoxTitle': '从本地构建获取——无需手动编写 JSON',
  'contractVerify.compile.artifactBoxHint':
    '选择一个 Foundry {artifact} 构建产物和项目目录（包含 {toml} 的文件夹）：下方的 Standard JSON 输入将根据产物的编译器 metadata 与磁盘上的源文件自动组装。Hardhat 的 {buildInfo} 文件可直接在产物选择器中选用——无需选择目录。',
  'contractVerify.compile.artifactLabel':
    '构建产物（Foundry out/<Contract>.json 或 Hardhat build-info）',
  'contractVerify.compile.sourcesDirLabel':
    '项目目录（仅 Foundry——包含 foundry.toml 的文件夹）',
  'contractVerify.compile.artifactReadFailed': '无法读取构建产物文件——{error}。',
  'contractVerify.compile.unknownError': '未知错误',
  'contractVerify.compile.sourceReadFailed': '无法读取某个源文件——{error}。',
  'contractVerify.compile.unnamedContract': '未命名合约',
  'contractVerify.compile.sourceFiles.one': '{count} 个源文件',
  'contractVerify.compile.sourceFiles.other': '{count} 个源文件',
  'contractVerify.compile.artifactSourcesPicked':
    '已选择 {files}——现在请选择 Foundry out/<Contract>.json 构建产物（或 Hardhat build-info 文件）以组装输入。',
  'contractVerify.compile.artifactLoadedHint':
    '已加载 Foundry 构建产物（{contract}，solc {version}）——请选择项目目录（包含 foundry.toml 的文件夹）以读取其 {files}。',
  'contractVerify.compile.artifactMissing':
    'metadata 中 {files} 里的 {count} 项在所选目录中未找到——Standard JSON 输入未填充。缺失：{missing}',
  'contractVerify.compile.artifactResolved':
    'Foundry 构建产物已解析——{matched}/{total} 个源文件已匹配；上方的 Standard JSON 已填充。',
  'contractVerify.compile.readingSources': '正在从所选目录读取 {files}…',
  'contractVerify.compile.inputLabel': 'Standard JSON 输入（Hardhat build-info 文件可原样使用）',
  'contractVerify.compile.buildInfoDetected':
    '检测到 Hardhat build-info——将提交其中的 {input} 对象（后端两种格式都接受）。',
  'contractVerify.compile.contractNameLabel': '合约名称（可选）',
  'contractVerify.compile.contractNamePlaceholder':
    '例如 Storage 或 contracts/Storage.sol:Storage——当输入编译出多个合约时必填',
  'contractVerify.compile.submitting': '正在编译并比对…',
  'contractVerify.compile.submit': '通过编译验证',
  'contractVerify.compile.submittingHint':
    '编译在本浏览器后端上运行，某个版本首次使用可能需要较长时间（约 9 MB 的编译器构建只需下载一次）。',
  'contractVerify.compile.bytecodeMismatch': '重新编译的字节码不匹配。',
  'contractVerify.compile.backendAnswered': '后端返回了“{kind}”，但没有匹配结果。',
  'contractVerify.compile.timeBudget':
    '编译运行超出时间预算——请尝试更小的输入或已下载的编译器版本。',
  'contractVerify.compile.verifiedExact':
    '已验证——重新编译的字节码与链上代码完全一致（{name}，solc {version}）。源代码已保存并标记为已验证。',
  'contractVerify.compile.verifiedMetadataOnly':
    '已验证——忽略 metadata 哈希后字节码一致（{name}，solc {version}）。源代码已保存并标记为已验证。auxdata 不同：',
  'contractVerify.compile.auxOnChain': '链上：{value}',
  'contractVerify.compile.auxRecompiled': '重新编译：{value}',
  'contractVerify.compile.mismatchHint':
    '{message} 请检查编译器版本、优化器设置，并确认合约部署时未把构造函数参数固化进运行时值（immutables）。',
  'contractVerify.compile.noErrorDetail': '编译器报告了错误但未提供详情。',
  'contractVerify.compile.none': '（无）',
};
