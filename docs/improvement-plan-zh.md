# 改进计划（竞品对比版）

> **这是计划，不是已发布行为。** 文中"现状"对应 HEAD
> `ece1665`（2026-12-23）；竞品信息是同一天的快照，动手前按 §14 重新核对。每做完一项：更新 README、CHANGELOG 和相关文档，再把这里的条目划掉；全部完成或被新计划取代后，把本文移入
> `docs/archive/`。

## 1. 结论

本项目在"轻量、本地、零配置、多链、数据诚实"这条线上没有直接对手：Blockscout 需要归档节点加 Postgres/Redis（主网库约 21
TB），Otterscan 绑定 Erigon，Ethernal 自托管是一整套 Compose 栈。差距集中在三处：

1. **交易分析深度**——没有 State Diff，调用树不解码参数，没有操作码级追踪。
2. **开发闭环**——没有构建产物自动验证，不能作为 forge /
   hardhat-verify 的验证目标，没有本地节点控制台。
3. **地址交易历史**——主网类链只能 `discovered`，外部索引源只能靠环境变量配置。

前两处都能在现有"浏览器 ↔
RPC"平面内完成，不需要索引器（§7、§8）。第三处需要一次产品化（§9.1）。

## 2. 对标对象与定位

| 项目                                  | 热度 / 活跃度（2026-12-23）                 | 数据来源                          | 运行门槛                                                                                                                |
| ------------------------------------- | ------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Blockscout                            | 4.8k★ · v12.0.0（2026-10-07）               | 全量索引器                        | 每链一实例；全归档节点；4 核 / 8 GB 起；一组 Rust 微服务；2026-04-22 起改为非开源许可（自托管免费，需署名，禁衍生分发） |
| Otterscan                             | 1.4k★ · v2.11.0（2025-11-06），之后无新版本 | 浏览器直连节点的 `ots_*` 原生索引 | 必须 Erigon ≥ 2.29（Anvil 可用）；Reth 仅部分实现，地址历史不可用                                                       |
| Ethernal                              | 274★ · v5.19.36（2026-12-19）               | 自建索引（监听节点）              | 托管 SaaS（免费档 1 工作区 / 10 合约 / 7 天保留）或 Docker Compose（Postgres、Redis 等）+ 域名                          |
| Rivet                                 | 929★ · 2025-03 后无提交                     | 纯 RPC                            | Anvil 专用 Chromium 扩展，已停更                                                                                        |
| Xylem / ethui explorer / Anvil DevNet | 8★ / 8★ / 0★                                | 纯 RPC / Blockscout 叠加          | 无状态 SPA；Anvil DevNet 约 10 个容器、8–12 GB                                                                          |
| Etherscan / Tenderly / Phalcon        | 托管闭源                                    | 自有索引与追踪集群                | 账号或 Key；仅作功能基准                                                                                                |

小项目（Xylem、Anvil
DevNet）只当作可行性佐证：它们证明 §7、§8 的几项能力不需要索引器也能做。

```mermaid
quadrantChart
    title 数据依赖 vs 交易分析深度
    x-axis "轻：纯 RPC、无索引" --> "重：全量索引 + 归档节点"
    y-axis "浅" --> "深"
    quadrant-1 "深分析 · 重依赖"
    quadrant-2 "深分析 · 轻依赖 ← 目标"
    quadrant-3 "浅分析 · 轻依赖"
    quadrant-4 "浅分析 · 重依赖"
    "my-block-explorer": [0.30, 0.42]
    "my-block-explorer（目标）": [0.30, 0.80]
    "Xylem / ethui explorer": [0.22, 0.36]
    "Rivet（仅 Anvil）": [0.18, 0.22]
    "Otterscan": [0.62, 0.55]
    "Ethernal（自托管）": [0.74, 0.60]
    "Blockscout": [0.90, 0.58]
    "Tenderly / Phalcon（托管）": [0.80, 0.92]
```

改进方向是向上（分析更深），不是向右（加基础设施）。

## 3. 能力矩阵

✓ 具备 · ◐ 部分或受限 · ✗ 缺失 · ? 未核实。本项目一列逐项读代码确认。

| 能力                         | 本项目                                            | Blockscout                                    | Otterscan                            | Ethernal                |
| ---------------------------- | ------------------------------------------------- | --------------------------------------------- | ------------------------------------ | ----------------------- |
| 零索引启动、任意 JSON-RPC    | ✓ `npx`，732 链一个实例                           | ✗                                             | ◐ 需 Erigon                          | ◐ 需监听同步            |
| 地址交易历史完整性           | ◐ 启发式发现 + 深扫；可选 Etherscan 兼容源        | ✓                                             | ✓                                    | ✓ 同步后，无回填        |
| 余额历史曲线                 | ✓                                                 | ✓                                             | ✗                                    | ?                       |
| 调用树                       | ◐ 只有选择器，帧内参数不解码                      | ✓                                             | ✓ 参数名、返回值、revert 定位        | ✓                       |
| 状态变更（余额 / 存储 diff） | ✗                                                 | ✓                                             | ✓                                    | ◐ 宣称支持              |
| 操作码级追踪 / gas 剖析      | ✗                                                 | ✓                                             | ◐                                    | ?                       |
| 内部交易                     | ✓                                                 | ✓                                             | ✓                                    | ✓                       |
| 嵌套 / 协议感知解码          | ◐ 仅 Safe 外层 + 内层选择器                       | ◐                                             | ✓                                    | ✓                       |
| EIP-7702 / ERC-4337          | ✓ / ✓                                             | ✓ / ✓（需 user-ops-indexer）                  | ✓ / ✗                                | ?                       |
| Blob 内容                    | ✗ 外链 Blobscan                                   | ◐                                             | ✗                                    | —                       |
| Vyper 验证                   | ✗                                                 | ✓                                             | ✓                                    | ?                       |
| 构建产物自动验证             | ✗                                                 | ✓（eth-bytecode-db）                          | ✗                                    | ✓                       |
| 作为 forge 的验证目标        | ✗                                                 | ✓                                             | ✗                                    | ◐                       |
| 代理解析                     | ◐ 1167 / 1967 / 1822 / Beacon + Sourcify 类型映射 | ✓ 更多模式 + 冲突上报                         | ◐                                    | ?                       |
| 读合约                       | ◐ 逐函数；有 simulate、estimate、state override   | ✓ 全部 getter 一次读                          | ✓ 一次读 + 自定义 block/sender/value | ✓                       |
| 存储浏览器                   | ✓ 布局 + 槽读取 + 类型化解码                      | ◐                                             | ◐                                    | ✓ 变量监听              |
| 代币 / NFT / 授权 / logo     | ◐ 发现式；无 logo                                 | ✓                                             | ✗（ots2 实验性）                     | ◐                       |
| 标签                         | ◐ 私有标签 + 69 条内置                            | ✓ 公共 + 私有                                 | ✓ Kleros                             | ?                       |
| 本地节点控制                 | ✗                                                 | ✗                                             | ✗                                    | ✓                       |
| 监控 / 通知                  | ✓ SSE + webhook                                   | ✓ 邮件                                        | ✗                                    | ✓ WebSocket             |
| 事件索引与查询               | ✓ 范围索引 + CSV + SQL 控制台                     | ✓ 全链                                        | ✗                                    | ◐                       |
| API / MCP                    | REST + OpenAPI / 12 个只读工具（本地）            | REST v2 + GraphQL / 16 个（仅托管 + PRO key） | ✗                                    | Etherscan 兼容子集 / 无 |
| 多链                         | ✓ 732 链 + 跨链探测                               | ◐ 每链一实例                                  | ✗                                    | ✓ 工作区                |
| i18n                         | ✗                                                 | ✓                                             | ✓                                    | ?                       |
| 覆盖度 / 诚实度标注          | ✓ 六级词汇 + 页面徽章                             | ◐ 索引进度横幅                                | ✗                                    | ✗                       |
| 安全默认                     | ✓ 仅 loopback、Host 白名单、拒绝跨站写、Key 脱敏  | ◐                                             | ◐                                    | ◐                       |

## 4. 不得倒退的领先面

实现下面任何条目时，这些是约束而不是可交换的筹码：

- **数据诚实度**：`live | cached-immutable | discovered | sampled | partial | unavailable`
  六级词汇加每页徽章（ADR-0002）；同类里只有 Blockscout 有相近的索引进度横幅。
- **分发与多链**：`npx` 一条命令、同源单进程、732 链。
- **本地独有面**：SQL 控制台、备份恢复、ops、PWA、本地编译验证、state
  override 模拟、AA / 7702 卡片。
- **MCP**：本地、私有、免 key。维护中的本地浏览器类项目都没有产品级 MCP。
- **安全默认**：自托管同类中最好。
- **许可**：MIT。Blockscout 自 2026-04-22 起已非开源。

## 5. 条目索引

规模：S = 一两个模块加单测；M = 新模块 + 视图 + 若干测试；L
= 多模块，需要拆成多波。

| 编号 | 条目                                                       | 优先级 | 规模      | 依赖            |
| ---- | ---------------------------------------------------------- | ------ | --------- | --------------- |
| 7.1  | ~~State Diff~~（已完成 2026-12-23）                        | P0     | M         | —               |
| 7.2  | ~~余额变化表~~（已完成 2026-12-23）                        | P0     | S         | 7.1             |
| 7.3  | ~~帧级 ABI 解码~~（已完成 2026-12-24）                     | P0     | M–L       | —               |
| 7.4  | ~~操作码追踪与 gas 剖析~~（7.4a / 7.4b / 7.4c 已完成 2026-12-24/25） | P0     | L（可拆） | 7.3             |
| 8.1  | ~~Etherscan 兼容验证端点~~（已完成 2026-12-24）            | P0     | M         | —               |
| 8.2  | ~~构建产物自动验证~~（已完成 2026-12-24）                  | P0     | S + M     | 建议在 8.1 之后 |
| 8.3  | ~~本地节点控制台~~（已完成 2026-12-24）                    | P0     | M–L       | —               |
| 9.1  | ~~地址历史索引源产品化~~（已完成 2026-12-24）              | P1     | M + M     | —               |
| 9.2  | ~~读合约一次读全部 + ABI 推断~~（已完成 2026-12-24）       | P1     | S–M       | —               |
| 9.3  | ~~代理解析补齐与冲突告警~~（已完成 2026-12-24）            | P1     | M         | —               |
| 9.4  | ~~MCP 工具面~~（已完成 2026-12-24）                        | P1     | 每工具 S  | 7.1、7.3、7.4   |
| 9.5  | ~~元数据：logo、ENS 头像、标签包~~（已完成 2026-12-24）    | P1     | M         | —               |

## 6. 通用约束

每个条目都要满足，验收时逐条对照：

| 约束       | 出处                                      | 对实现的要求                                                                                                                     |
| ---------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 平面归属   | ADR-0001、ADR-0007                        | 节点能力类数据只在浏览器对用户选的 RPC 读取，后端不代理、不索引；需要持久化的数据才经后端落 DuckDB                               |
| 探测三件套 | ADR-0007                                  | 显式请求预算；"此 RPC 不支持"状态加 Retry；挂起供应商的回归测试                                                                  |
| 懒加载     | ADR-0007                                  | 重请求（State Diff、操作码追踪）默认不发，卡片进入可视区或用户点击才发                                                           |
| 诚实度     | ADR-0002                                  | 选定覆盖级别并接徽章；不补零，不把部分写成完整；文案改动是被测契约                                                               |
| 写入层级   | ADR-0003                                  | 新写端点必须选层：非破坏性用 opt-in，原生权力用 strict                                                                           |
| 验证来源   | ADR-0006                                  | 新来源要扩展 `src/types/contractSource.ts` 的联合类型、`ContractInfoCard` 的来源 chip，并声明取代顺序                            |
| 路由与挂载 | ADR-0008                                  | 路由表和挂载由集成者统一接线；字面量先于 `:param`；gate 只作用于自身前缀                                                         |
| API 文档   | `tests/unit/openapiRouteCoverage.test.ts` | 新 API 路由进 OpenAPI 和 `docs/API.md`                                                                                           |
| 页面文档   | `tests/unit/docsTruth.test.ts`            | 新页面路由写进 `docs/ARCHITECTURE.md`                                                                                            |
| 覆盖声明   | `tests/unit/dataCoverageManifest.test.ts` | 新页面在 `src/views/dataCoverage.ts` 声明级别，非 `live` 必须渲染徽章                                                            |
| util 分层  | `src/util/AGENTS.md`                      | 新 util 只能深导入、不建 barrel；不 import database / server / routes / mcp                                                      |
| MCP 边界   | AGENTS.md、`docs/MCP.md`                  | 独立进程：持久数据走 REST，链上读取用自带 viem client，不碰 DuckDB；工具保持只读                                                 |
| 验证纪律   | AGENTS.md 不变量 10                       | `pnpm typecheck`、`pnpm lint`、`vitest --changed`、真实浏览器冒烟；动了 tests / package / lockfile 再加一次全量 `--maxWorkers=4` |

## 7. P0-A 交易分析深度

四项都在浏览器 ↔ RPC 平面。公共 RPC 对 `debug_*`
支持参差，历史交易的 prestate 需要归档节点，所以本地节点（Anvil、Hardhat、自建 Geth）是主场景。

### 7.1 State Diff（已完成，2026-12-23）

- **目标**：交易页新增"状态变更"卡片，按地址列出原生币余额、nonce、code、storage 槽的前后值；拿到布局时存储值按类型解码。
- **证据**：Blockscout 交易页的 State 标签；Otterscan 的 State
  Diff（`trace_replayTransaction`）；Etherscan 团队说明其 state
  changes 用 Erigon 的 `trace_replayTransaction`；Xylem 用 `prestateTracer`
  的 diffMode；Tenderly、Phalcon 的核心面板。
- **现状**：`src` 内 `prestate`、`trace_replayTransaction` 零命中；`stateDiff`
  只出现在模拟用的 state override 解析（`src/util/stateOverride.ts`）。
- **设计**：
  - 新增 `src/util/stateDiffRpc.ts`，与 `callTraceRpc.ts` 同级同模式：先试
    `debug_traceTransaction` +
    `prestateTracer`（`tracerConfig: { diffMode: true }`；这个 tracer 只有
    `diffMode`、`disableStorage`、`disableCode` 三个配置）；不支持时回退
    `trace_replayTransaction(hash, ['stateDiff'])`。
  - 新增
    `src/util/stateDiffFormat.ts`（纯函数）：把两种返回形状归一成一个内部类型
    `StateDiff`。
  - 新增 `src/views/Transactions/detail/StateDiffCard.tsx`，挂进交易详情页，与
    `CallTraceCard` 并列。
  - 存储解码：用
    `useStorageLayout`（`src/services/contracts.ts`）取布局，固定槽成员按类型显示；mapping 和动态数组的槽先原样显示并标注"计算槽"。
- **降级**：预算 10 秒；不支持 tracer 的节点进入
  `unsupported`；非归档节点上的历史交易失败时显示可重试的错误。无法从返回判断提供方是否关闭了 storage 采集，所以卡片常驻一行说明（采集被关闭的节点不报存储变更），不把它说成"无变化"。
- **诚实度**：交易路由是 `live`，State
  Diff 成功时不变；不支持和失败是状态，不是数据。
- **风险**：大交易（如 DEX
  swap）的 prestate 可达数千槽，响应体大且慢，需要按地址折叠并显示计数。
- **验收**：
  - ✓ 两种返回形状的归一化单测，含 0 值、被删除账户和单侧报告的槽（16 例）。
  - ✓ 挂起供应商回归测试（假计时器，10 秒预算到点进入可重试的错误态）。
  - ✓ 不支持文案被测试钉住。
  - ✓ Anvil
    1.7.1 真实浏览器冒烟：部署、转账、槽写入、计算槽写入四笔交易，1280px 与 390px。
- **实现记录（2026-12-23）**：
  - 文件：`src/util/stateDiffRpc.ts`、`src/util/stateDiffFormat.ts`、`src/views/Transactions/detail/StateDiffCard.tsx`（样式在
    `detail/styles.ts`）。
  - 实测 wire 形状（Anvil）：`{ pre, post }`，`nonce`
    是 JSON 数字，storage 两侧只列变化的槽。所以一侧缺失的槽按零值读，而不是当作未知。
  - 删除判定：post 缺失或为空，或显式清零形态（`code: "0x"`、余额 0）才算删除；只看到余额归零不判定为删除。
  - Anvil 没有 `trace_replayTransaction`（-32601），回退路径只有单测覆盖。
  - 类型化解码复用 `src/util/storageSlots.ts` 的 `formatInplaceWordValue`（从
    `StorageLeafValue` 抽出，两处共用）。
  - 没做到的：带存储布局的真实合约冒烟（Anvil 上的测试合约未验证，类型化显示只有单测）；超过 200 个槽时只显示前 200 行和剩余计数。

### 7.2 余额变化表（已完成，2026-12-23）

- **目标**：把 7.1 的原生币变化与收据里的 ERC-20 / 721 / 1155
  Transfer 合成一张"地址 × 资产 × 前后值"的表。
- **证据**：Phalcon 的 Balances changed（地址 × 代币 × Δ ×
  USD）；Tenderly 的 Fund Flow。
- **现状**：`TokenTransfersCard` 只列 Transfer 事件；原生币变化散在调用树里。
- **设计**：新增 `src/util/balanceChanges.ts`（纯函数），输入 `StateDiff`
  和已解码日志，输出按地址分组的行。USD 列用 `useTokenUsdPrices` /
  `nativeAmountToUsd`（`src/services/prices.ts`），有价才显示，否则"—"。资金流图不在本条范围。
- **诚实度**：卡片注明"仅含本交易触及的余额"；7.1 不可用时整卡
  `unavailable`，不退回只列 Transfer。
- **验收**：
  - ✓ 合成逻辑单测（同址多资产、0 值、无价）10 例，卡片单测 10 例（含与 7.1 共用一次请求）。
  - ✓ Anvil
    1.7.1 真实浏览器冒烟：ETH 转账、ERC-20 转入与转回、0 金额转账、ERC-721
    mint；1280px 与 390px。
- **实现记录（2026-12-23）**：
  - 文件：`src/util/balanceChanges.ts`（纯函数）、`src/views/Transactions/detail/BalanceChangesCard.tsx`；卡片挂在调用树与 State
    Changes 之间。
  - 表格用现有的 `DataTable`：地址 × 资产 × 变化 × 前后值 ×
    USD。原生币有前后值；代币行只有净变化，前后值显示"—"并在悬停提示里说明未读取。
  - 与 7.1 共用请求：`fetchStateDiff` 按 `chainId:txHash`
    缓存进行中和已完成的结果（`createTtlLruCache`，5 分钟、32 条上限），失败不缓存。实测两张卡片都展开只发一次
    `debug_traceTransaction`。
  - 地址顺序：状态变更里的账户在前，只出现在 Transfer 日志里的地址按出现顺序在后，零地址（基础费销毁、NFT
    mint 的发起方）始终最后。净变化为 0 的行保留并显示 `0`。
  - 小额显示：新增 `formatAmountPrecise` /
    `formatValuePrecise`（`src/util/format.ts`）——低于 0.0001 时保留三位有效数字（如
    `0.0000345 ETH`），不再显示成
    `<0.0001`；7.1 的余额行也改用它。大额余额的前后值仍是 4 位小数，手续费很小时两侧文字相同，精确值在悬停提示和变化列里。
  - 没做到的：Anvil 没有 Multicall3，代币符号和精度的真实读取是靠临时部署在 Multicall3 地址上的替代合约验证的；"不支持"分支只有单测覆盖；价格快照超过 10 分钟时 USD 单元格为空而不是"—"（沿用
    `UsdValue` 的既有行为）。

### 7.3 帧级 ABI 解码（已完成，2026-12-24）

- **目标**：调用树每个帧显示函数名、已解码参数、返回值和 revert 原因；支持 Safe、multicall、Universal
  Router 的一层嵌套解码。
- **证据**：Otterscan 的调用树带参数名、返回值和 revert 源码定位；Ethernal 已解码参数；Phalcon、Tenderly 递归解码。
- **现状**：`fetchCallTraceTree` 只发 `debug_traceTransaction` +
  callTracer（`src/util/callTraceRpc.ts`），结果由 `src/util/traceFormat.ts`
  归一；`CallTraceCard` 每帧只显示 selector 和 gas 占比；顶层 calldata 由
  `FunctionCallCard` 解码（`decodeFunctionCall`）；Safe 只解外层
  `execTransaction`（`src/util/safeDecode.ts`）。
- **设计**：
  - 新增 `src/util/traceDecode.ts`（纯函数，MCP 可复用）：输入 `CallTraceNode`
    树和 `resolveAbi(address)`，输出逐帧解码结果。浏览器侧的 `resolveAbi` 用
    `fetchContractAbi`（`src/services/contracts.ts`，含用户粘贴的自定义 ABI），按地址去重并走已有的一级缓存。
  - 代理帧：`resolveProxyImplementation` 命中时同时尝试实现合约的 ABI。
  - 嵌套规则：帧参数里有 `bytes` 且恰好等于某个子帧的 `input`
    时，把该子帧按外层参数位置配对。这是一条通用规则，覆盖
    `execTransaction.data`、`aggregate3(callData[])`、Universal Router 的
    `execute(commands, inputs)`。
  - 选择器命中多个候选 ABI 时并列展示，不静默取第一个。
  - revert：子帧的 `output` / `error` 用 `describeRevertData(data, abi)` 解出
    `Error(string)` 或自定义 error。
  - 视图：`CallTraceCard` 加 Decoded /
    Raw 切换；树先渲染，解码渐进填充，不阻塞首屏。
- **诚实度**：找不到 ABI 的帧保持现状（仅 selector）；使用自定义 ABI 时显示来源 chip；"未找到 ABI"不等于"不是函数调用"。
- **风险**：一棵树可能涉及几十个地址，ABI 读取要去重、缓存并设总预算；错误 ABI 解出乱码时回退为原始 hex，不抛错。
- **验收**：
  - ✓ 纯函数单测（14 例）：嵌套配对、代理候选、选择器冲突、revert、未命名参数/返回值路径。
  - ✓ 解析器单测（12 例）：代理探测、自定义 ABI 回退、去重/缓存/共享请求、超时与迟到结果。
  - ✓ 卡片单测（15 例，含既有 6 例）：解码渲染、来源 chip、冲突并列、超时说明、Decoded
    / Raw 切换、换交易后的迟到结果丢弃。
  - ✓ Anvil 1.7.1 浏览器冒烟：aggregate3
    multicall（两个内层 transfer）、Safe 风格 proxy `execTransaction` → 实现 →
    token、失败回滚（`ExecFailed` 与
    `InsufficientBalance(...)`）；1280px 与 390px。注：Safe 风格用 EIP-1967 代理承载（`resolveProxyImplementation`
    目前不识别 Safe 槽 0 单例，见 9.3）。
  - 未做：MCP 的 `trace_transaction`
    复用（9.4 落地时接入；本模块保持纯函数、无浏览器依赖）。
- **实现记录（2026-12-24）**：
  - 文件：`src/util/traceDecode.ts`（纯同步解码）、`src/views/Transactions/CallTrace.tsx`（Decoded
    /
    Raw 视图）、`src/views/Transactions/traceAbi.ts`（浏览器 ABI 解析器）、`src/views/Contract/useStoredCustomAbi.ts`（导出
    `readStoredCustomAbi`）。
  - ABI 来源顺序：`fetchContractAbi`（后端已验证来源，标签取
    `verificationStatus`）→ 代理探测（`resolveProxyImplementation`，仅在 ABI 缺失或帧选择器未覆盖时探测；命中后取实现合约 ABI，chip 为
    `implementation 0x…`）→ 本地自定义 ABI（仅当前两者都没有时，chip 为
    `custom ABI`）。`fetchContractAbi` 本身无缓存，解析器自带 5 分钟 TTL
    LRU（500 条）加同键 in-flight 共享，空结果也缓存；每棵调用树的 ABI 读取并发上限 4、总预算 10 秒，到点未完成的地址保留 selector 并显示超时说明，迟到结果仍会填充。
  - 嵌套配对只对直接子帧：`execTransaction.data`
    的配对出现在 DELEGATECALL 实现帧（其直接子帧是内层调用），代理根帧的 `data`
    只做缩短显示；重复的相同子帧输入按顺序一一消费。
  - 冲突与去重：同一选择器命中多个候选 ABI 且解出不同结果时并列显示并各带来源 chip；解出完全相同的结果只保留第一个（已验证优先于实现、再优先于自定义）。
  - 返回值和 revert：成功帧按该候选 ABI 的 outputs 解码；失败帧先按候选 ABI 解自定义 error，再退回内置
    `Error(string)` / `Panic`。未命名参数路径为 `arg<i>`，未命名单返回值为
    `return`、多返回值为 `return[i]`。
  - Raw 模式保持改动前的渲染（帧行只显示 selector 等基础信息），Decoded 为默认并保留 selector；树先渲染，ABI 逐个解析后渐进填充。
  - 没做到的：`resolveProxyImplementation`
    不识别 Safe 槽 0 单例（9.3）；代理实现地址大小写不同会导致一次重复的 `/abi`
    请求（无害）；线上验证用本地手动验证写入 ABI 模拟，未连 Sourcify。

### 7.4 操作码追踪与 gas 剖析（7.4a / 7.4b 已完成 2026-12-24；7.4c sourceMap 已完成 2026-12-25）

- **目标**：交易页提供 (a) 失败帧及其 pc 列表（"跳到 revert"）；(b) 按操作码聚合的 gas 表和前 N 个热 pc；(c) 懒加载的反汇编 / 栈视图。源码映射后置：第一版接受没有源码映射（决策 7）。
- **证据**：Blockscout 的 Raw Trace；Anvil
  DevNet 的步进调试器和 gas 剖析；Tenderly 的火焰图；Phalcon 的 debugger。
- **现状（7.4a 之前）**：`structLog`、`opcode`、`disassem` 零命中。
- **设计**：
  - 新增 `src/util/opcodeTraceRpc.ts`：先用默认 tracer（关 stack / memory /
    storage）取 structLogs 的
    `pc`、`op`、`gas`、`gasCost`、`depth`；用户选中某帧后再请求保留 stack 的一段（7.4b）。
  - 新增 `src/util/evmOpcodes.ts`：操作码表和推断器。
  - 新增
    `src/util/opcodeTrace.ts`（纯函数，MCP 可复用）：归一化、按操作码聚合自有 gas、热 pc、帧对齐、失败帧 pc。
  - 与 7.3 的帧按 depth 和 CALL 类操作码顺序对齐（不是 pc 区间；见实现记录）。
- **降级**：structLogs 超过 20 万条时只返回聚合并标 `partial`；预算 15 秒。
- **诚实度**：没有源码映射时只显示 pc 和操作码，不假装对应到源码行。
- **风险**：复杂交易的 trace 可达数十 MB；公共 RPC 普遍禁用或超时。
- **验收**：
  - ✓ 操作码表单测（12 例）：149 个操作码的编号/分类/描述、PUSH1–32 立即数字节、推断器与未知操作码。
  - ✓ 分析器单测（24 例）：归一化与畸形条目、CALL 自有成本（转发 gas 扣除）、排序与热 pc 分组/上限、真实探针拓扑的帧对齐（无代码 CALL 不抢步）、三层嵌套、无 callTracer 退化、OOG 型失败（`fromLastStep`）、200,001 步截断、根帧失败标记。
  - ✓
    RPC 单测（12 例）：两种 tracer 并行请求、callTracer 失败退化、不支持分类、`-32602`
    参数回退、缓存复用/失败丢弃/超时。
  - ✓ 卡片单测（11 例）：懒加载、失败帧与 12 步窗口、gas 表截断提示、partial/empty/unsupported/error、换交易迟到结果丢弃。
  - ✓ Anvil 1.7.1（`--steps-tracing`）浏览器冒烟：探针交易显示 576 步 · 4 帧 ·
    1 失败，失败帧 `#3 STATICCALL 0xa16e…d2be 0x132e4f3c` / `execution reverted`
    / 按钮 `revert: pc 156 · REVERT`，点击后 12 行步窗末行即
    `pc 156 REVERT`；GAS 表 SSTORE 3 次 42,200（50.4%）、CALL 3 次 34,500（41.2%
    = EOA 调用 34,300 + 两个真实 CALL 各 100）、STATICCALL 1 次 100；热 pc 首位
    `#0 … pc 235 CALL 34,300`；展开前 0 个 trace 请求、展开后 2 个（structLogs +
    callTracer）；纯转账交易显示空状态；与 Call
    Trace 同页展开互不影响；1280px 与 390px 无横向溢出、无 console 错误。
  - 当时未做：7.4b /
    7.4c（7.4b 见下）；unsupported 与 partial 的浏览器路径仅单测覆盖（真实节点造不出）。
- **实现记录（2026-12-24）**：
  - 文件：`src/util/evmOpcodes.ts`（149 个操作码：0x00–0x0b、0x10–0x1d、0x20、0x30–0x3f、0x40–0x4a、0x50–0x5f、PUSH1–32、DUP1–16、SWAP1–16、LOG0–4、0xf0–0xf5、0xfa、0xfd–0xff，含 Cancun 的 PUSH0
    / TLOAD / TSTORE / MCOPY / BLOBHASH /
    BLOBBASEFEE）、`src/util/opcodeTrace.ts`（纯同步分析）、`src/util/opcodeTraceRpc.ts`（默认 tracer +
    callTracer 并行、15 秒预算、5 分钟 TTL LRU
    32 条、失败不入缓存、选项被拒时回退无选项请求）、`src/views/Transactions/detail/OpcodeTraceCard.tsx`（+
    `styles.ts` 追加样式）；卡片挂在 `Detail.tsx` 的 Call Trace 之后。
  - 对齐规则：callTracer 的 DFS 前序每个节点即一帧（索引 = 前序序号）；在帧的 CALL 类操作码步处按类型顺序消耗下一个子帧（类型不匹配的子帧跳过，成为
    `stepCount: 0` 的帧），下一步 depth 变深才入栈——实测 EOA
    / 预编译调用不产生 depth+1 步但 callTracer 仍列出子帧，所以不能只在 depth 变化时对齐。无 callTracer（或 callTracer 失败）时按 depth 变化推断帧，标签为
    `#N depth D frame`，并显示未对齐提示。
  - 自有 gas：非 CALL 类操作码取节点 `gasCost`；CALL 类操作码的 `gasCost`
    含转发 gas（实测 Anvil：父 `gasCost 25584`、子首步 `gas 25484`
    → 自有 100；EOA 调用 `gasCost 62791`、callTracer 子帧 `gas 0x6f4b`
    → 自有 34300），有子步时扣下一深度步的 `gas`，无子步时扣 callTracer 子帧的
    `gas`。表内份额分母是各操作码自有 gas 之和，不声称等于交易
    `gasUsed`（后者含 21,000 固有成本与退款）；脚注说明。
  - 失败帧：callTracer 的 `error` / `revertReason`
    或帧内出现 REVERT/INVALID 即失败；pc 取帧内最后一个 REVERT/INVALID 步，没有则取最后执行步（`fromLastStep: true`，如 OOG）。交易级
    `failed`
    为真时根帧一律标失败——即使 REVERT 步只在被 catch 的子帧里（集成期修正并补测试）。
  - 截断：原始步数超过 200,000 时只分析前 200,000 步，`steps`
    返回空数组（释放内存），`totalSteps`
    保留原始数、`partial: true`，聚合 / 热 pc
    / 帧区间基于已分析前缀；UI 此时不提供步窗。
  - 状态：空状态（`totalSteps === 0`）在 Anvil 未加 `--steps-tracing`
    或纯转账（无字节码）时出现，文案同时提示两种原因；Anvil 1.7.1 不加
    `--steps-tracing` 时默认 tracer 返回 `structLogs: []`（实测）。
  - 与 Call Trace 同时展开时 callTracer 会各发一次（未共享缓存，无功能影响）。
  - 没做到的（7.4a）：unsupported /
    partial 的真实浏览器路径未测（单测覆盖）；公共 RPC 未验证（普遍禁用
    `debug_*`）。
- **7.4b 验收（2026-12-24）**：
  - ✓ 反汇编单测（10 例）：STOP、PUSH0、PUSH 立即数与 pc/size、大小写归一、未定义字节（0x0c
    →
    INVALID，0xfe 表内 INVALID）、截断 PUSH2/PUSH32、非法/奇数/空/裸/空白输入、立即数不被当指令、真实序言分类与描述、256 个单字节全表。
  - ✓ 栈提取单测（13 例）：根帧完整栈、嵌套子帧步骤不混入、EOA 子帧返回 null（无步）、无 callTracer 的 depth 推断帧、缺失/畸形栈条目过滤、非法索引 /
    raw / 零步帧返回 null、嵌套 CALL 对齐、20,000 步上限（`truncated` 且
    `totalSteps` 只计自有步）、>20 万步前缀截断、`analyzeOpcodeTrace` 不泄漏
    `stack`。
  - ✓ RPC 单测（新增 21 例）：栈请求发送
    `{disableStack:false, disableMemory:true, disableStorage:true}`
    并与 callTracer 并行、缓存复用、按 (tx, 帧) 区分、reset 后重请求、选项被拒（`-32602`）回退无选项、不支持（`-32004`）→
    `OpcodeTraceUnsupportedError`、callTracer 失败仍返回帧步骤、零步帧拒绝、超时
    `TimeoutError`、失败不缓存；`fetchFrameCode`：前一块非空、前一块空 + 同块非空、都空、前一块抛错回退 latest、latest 也抛错则拒绝、`blockNumber`
    为 null / 0、地址大小写无关缓存、畸形结果拒绝、失败不缓存。
  - ✓ 卡片单测（新增 20 例）：默认帧选择（优先失败帧、否则根帧）、无帧有步时隐藏、Load
    disassembly 摘要 / 代码块 / 执行标记 / 仅执行过滤 / 空过滤 /
    200 行分块与切帧重置 / 重复执行 `×N` / 截断 PUSH / latest 说明 /
    block 与 init-code 来源 / `blockNumber` 透传 null
    / 无代码 / 代码错误 + 重试 / CREATE2 用 `input` 不发 RPC / 推断帧无目标 /
    CREATE 无 `input` / 栈单元顶在左与 title 与空栈 `—` /
    partial 不可用提示与栈段截断后以栈步计算执行标记 / 不支持 / 超时 + 重试 / 通用错误 + 重试 / 切帧重置并丢弃迟到结果。
  - ✓ Anvil 1.7.1（`--steps-tracing`）浏览器冒烟（探针合约
    `Probe`：部署交易块 1、`set(42)` 块 2、`run()` 块 3（两次
    `STATICCALL fail(n)`，`fail(7)` 回滚于 pc 240））：见实现记录。
- **7.4b 实现记录（2026-12-24）**：
  - 文件：`src/util/evmDisassemble.ts`（`disassembleBytecode`
    线性字节遍历；PUSH 取可用字节作 `immediate`，不足时 `truncated`；未知字节 →
    `INVALID`）、`src/util/opcodeTrace.ts`（内部分析器泛化为
    `analyzeTrace<Step>`；`extractFrameStackTrace` 只取该帧自有步
    `step.depth === frame.depth`，单帧上限
    `FRAME_STACK_MAX_STEPS = 20_000`，`totalSteps = frame.stepCount`）、`src/util/opcodeTraceRpc.ts`（`fetchOpcodeStackTrace`：带栈选项 +
    callTracer 并行、20 秒预算 `OPCODE_STACK_BUDGET_MS`、独立 8 条 TTL
    LRU 缓存、`resetOpcodeTraceFor`
    清空该缓存；`fetchFrameCode`：`blockNumber - 1` → 同块 → `latest`
    兜底，32 条缓存，RPC 失败才回退、不以 latest 掩盖协议错误）、`src/views/Transactions/detail/OpcodeFrameInspector.tsx`（帧选择、`Load disassembly`、`Executed path`
    / `Disassembly` 切换、仅执行过滤、`Load stack`
    后每步栈单元顶在左并带完整 title、200 行分块、按帧 key 重挂载实现切帧重置与迟到结果丢弃）、`OpcodeTraceCard.tsx`（`blockNumber?: number | null`
    透传）、`styles.ts` 追加 10 个样式；`Detail.tsx` 传 `txBlockNumber`
    的数值形式。
  - 栈顺序：节点 `structLogs[].stack` 是**底→顶**（栈顶为最后一个元素；Anvil
    1.7.1 实测：`PUSH1 0x80; PUSH1 0x40` 后 `MSTORE` 步为
    `["0x80","0x40"]`）；工具层保留原字符串，UI 反转显示（顶在左），每步最多显示 3 项并附
    `+N`，`title` 为完整栈每项一行，空栈显示 `—` / `empty stack`。
  - 执行路径只列该帧自有步（`step.depth === frame.depth`），与栈段一致；行号改为帧内序号
    `#1…`（`data-step-index` 为 0 起帧内偏移）。集成期修正：首版直接切
    `[firstStep, lastStep]`
    跨度会把嵌套子帧的步骤混入根帧执行路径并让根帧显示 32 行（实际 13 步）。
  - 反汇编诚实度：CALL 类帧读目标地址在 `blockNumber - 1` 的代码（同块部署则读
    `blockNumber` 并注明 "code read at the end of block
    N"；历史状态不可用回退 latest 并显示 caveat）；CREATE /
    CREATE2 帧直接用 callTracer 的 `input`（init code）且不发 `eth_getCode`；无
    `to`
    的推断帧不给反汇编按钮并说明原因；没有源码映射，只显示 pc 与操作码（决策 7）。
  - 冒烟实测：`set`
    帧：`955 bytes · 607 instructions · code read at block 1 (the block before this transaction)`；仅执行过滤 128/128；栈单元
    `pc 4 MSTORE → 0x40 · 0x80`（title
    `0x40\n0x80`）、`pc 11 JUMPI → 0xf · 0x1 · 0x0`（与节点原始底→顶数组反转一致）；展开后 RPC 恰为 1 次
    `eth_getCode(addr, "0x1")` + 带栈 `debug_traceTransaction` +
    callTracer。`run`：默认选中失败帧
    `#1 STATICCALL … 0x132e4f3c · 204 steps`（首块 200 of 204），仅执行过滤找到
    `pc 240 REVERT ×1`，第 200 步栈 `0x80 · 0xe4 · 0x7 +2`（title
    5 行，与节点原始 `["0x132e4f3c","0x68","0x7","0xe4","0x80"]`
    反转一致）；切到根帧 `#0`
    为 321 步（`Showing 200 of 321 steps`，不混入子帧）、已载代码 / 栈 / 加载态全部重置；切到
    `#2` 为 118 步。部署交易
    `#0 CREATE`：17 步、`984 bytes · 628 instructions · init code from the call trace`，期间 0 次
    `eth_getCode`。1280px 与 390px（执行路径与反汇编视图）无横向溢出、无 console 错误、无失败请求。
  - 没做到的（7.4b）：7.4c sourceMap；`latest`
    回退、无代码、CREATE 无 input、推断帧无目标、栈不支持 / 超时等分支仅单测覆盖（Anvil 造不出历史状态缺失等状态）；公共 RPC 未验证。
- **7.4c 验收（2026-12-25）**：
  - ✓ 源码映射解析单测：`s:l:f:j:m` 空字段继承、负/畸形字段、Sourcify `{id}` 与 solc 纯数字 id、UTF-8 字节偏移的 line/column/snippet、按指令序号（而非字节 pc）映射、生成源码 `-1`/未知 id/缺失源码跳过。
  - ✓ 数据来源单测：Sourcify v2 `runtimeBytecode`/`creationBytecode` + `sourceIds` 提取并落库；本地编译（verify/compile、Etherscan 兼容端点、artifact 扫描共用的 `compileForVerification`）从 solc 输出提取两张 source map 与 `sources[].id`；`contract_sources.source_map` 0026 迁移、读写回与畸形 JSON 容错。
  - ✓ 前端服务单测：`/source` 响应取 runtime/creation map、单文件 `sourceCode` 回退、未验证/畸形/缺源码返回 null、5 分钟缓存（含 null）、失败不缓存可重试、20 秒预算超时。
  - ✓ 组件单测：加载反汇编同时按 runtime/creation 取 source map；反汇编与执行路径行显示 `File.sol:line` 及完整 title；无 source map / 创建帧无目标地址 / 超时 / 离线 / 通用失败 / unmapped / latest 代码 caveat 状态与 Retry；切帧丢弃迟到结果。
  - ✓ 真实浏览器（Anvil 1.7.1 `--steps-tracing` + 一次性 DuckDB，Vault 经 `verify/compile` 精确验证）：`/source` 返回 runtime/creation source map 与 `sourceIds`；失败 withdraw 交易展开 Opcodes & Gas，帧 #0（107 步）Load disassembly 显示 `797 bytes · 508 instructions · code read at block 3`，首 200 行中 186 行带 `Vault.sol:line`，执行路径 107 步中 69 步带源码位置；失败 `pc 381 REVERT` 映射到 `Vault.sol:15:9` 且 title 为 `require(balances[msg.sender] >= amount, "insufficient balance");`（与源文件第 15 行一致）；390px 无横向溢出、无 console/page 错误。
  - ✓ 门禁：全量 `vitest run --maxWorkers=4` **464 文件 / 6,226 通过 / 2 跳过**；`pnpm typecheck`、`pnpm lint`（0 errors / 95 warnings）、`pnpm build` 通过。
- **7.4c 实现记录（2026-12-25）**：
  - 存储与来源：`src/types/contractSource.ts` 新增 `ContractSourceMap { runtime?, creation?, sourceIds }`，`contract_sources` 新增 `source_map text`（`drizzle/0026_petite_mister_fear.sql`，drizzle-kit 生成含 snapshot/journal）；`sourceCache` 读写校验，`ContractSourceService.saveLocalCompileVerification` 接收 `sourceMap`。Sourcify fetch 追加 `runtimeBytecode,creationBytecode,sourceIds` 字段并由 `extractSourcifySourceMap` 归一；`CompileVerifyService.buildCompileInput` 追加 `evm.bytecode.sourceMap` / `evm.deployedBytecode.sourceMap`，`compileForVerification` 用 `extractCompiledSourceMap` 把 `output.sources[].id` 与两张 map 放进 `saved`（因此本地编译、Etherscan 端点与 artifact 扫描自动带上）。
  - 浏览器读取：`src/util/sourceMap.ts`（纯解析/定位/映射，无 `Buffer` 依赖）；`src/services/contractSourceMap.ts` 走现有 `/source` REST，`FRAME_SOURCE_MAP_BUDGET_MS = 20_000`、5 分钟 32 条 LRU、失败丢缓存；单文件 bundle 用唯一 `sourceIds` 键回填 `sourceCode`。`OpcodeFrameInspector` 在用户点击 Load disassembly 后才取 map（不增加默认请求），按帧类型选 runtime/creation，创建地址取 callTracer 的 `to`；`OpcodeTraceCard` 不需改协议。
  - 展示：反汇编行与执行路径行在末尾追加 `File.sol:line` 源位置单元格（`data-source-file`/`data-source-line`，title 为 `路径:行:列` + 该行源码，长行截断 160 字符）；无法映射时保留 pc/操作码不造数据；`latest` 代码回退额外显示 source map caveat。所有新状态文案入 `txCards.opcode.frame.sourceMap*` en/zh。
  - 已知限制：升级前已缓存的 `contract_sources` 行没有 `source_map`（30 天验证缓存期内），需清缓存或重新验证后才会出现源码位置；Blockscan 来源与手动信任标记没有 source map（控件诚实显示不可用）；CREATE/CREATE2 帧依赖 callTracer 给出创建地址且该地址已有验证源码；未提供 generatedSources（solc 生成的 Yul 工具源 id 跳过，不显示虚假行号）。
- **拆分**：7.4a 聚合 + 失败 pc（已完成 2026-12-24）；7.4b 反汇编 / 栈（已完成 2026-12-24）；7.4c
  sourceMap（已完成 2026-12-25）。

## 8. P0-B 开发闭环

### 8.1 Etherscan 兼容验证端点（已完成，2026-12-24）

- **目标**：`forge verify-contract --verifier blockscout --verifier-url <本地 explorer>`
  和 `hardhat-verify --network localhost`
  直接对本地 explorer 验证成功，页面立即显示源码。
- **证据**：Blockscout 支持同样的 forge 用法，且该路由免 key；Anvil DevNet 让
  `[etherscan] local = { key = "any", url = … }` 生效。
- **现状**：验证来源的读取顺序是 DB → Sourcify → Blockscan →
  Routescan（`fetchFromBlockscan` 用 Routescan 的
  `module=contract&action=getsourcecode`，见
  `src/services/contractSource/sourceFetch.ts`）；没有任何 Etherscan 格式的写入端点。
- **设计**：
  - 新路由模块 `src/routes/etherscan.ts`，挂在 `/api/chains/:chainId/`
    下（最终路径见"风险"）。
  - 写：`module=contract&action=verifysourcecode`，表单编码（`contractaddress`、`sourceCode`、`codeformat`、`contractname`、`compilerversion`、`optimizationUsed`、`runs`、`evmversion`、`constructorArguements`、`licenseType`
    等）→ 组装 Standard JSON input → 走现有 `CompileVerifyService`，与
    `POST …/verify/compile` 同一条路径。
  - 轮询：按协议返回 guid，并实现
    `checkverifystatus`（本地其实是同步完成的，但 forge / hardhat 都会轮询）。
  - 读：`getsourcecode`、`getabi`、`getcontractcreation` 映射到
    `ContractSourceService` 和创建信息。
  - Vyper（`codeformat=vyper-*`）诚实返回不支持。
- **权限**（决策 3）：opt-in 层。`ADMIN_TOKEN` 未配置时放行；已配置时 `apikey`
  表单字段（或 `x-admin-token`）必须等于它，对应 forge 配置
  `[etherscan.<chain>] key = "<ADMIN_TOKEN>"`。非浏览器客户端不带 Origin，`rejectCrossSiteWrites`
  自然放行。
- **约束**：独立子应用，gate 只作用于自身前缀，挂载顺序不遮蔽兄弟路由（ADR-0008），并给
  `tests/unit/mountGateIsolation.test.ts` 补组合用例；进 OpenAPI；在
  `docs/CONFIG.md`、`docs/INSTALLATION.md`、README 写明 foundry.toml 和 hardhat.config 的写法。
- **风险**：forge 和 hardhat 的请求字段细节有差异；Foundry 文档要求 blockscout 的
  `--verifier-url` 以 `/api?`
  结尾。两种工具都要用真实版本打通，以抓包为准，然后把最终 URL 写进文档。
- **验收**：
  - ✓ Anvil 上
    `forge verify-contract --verifier blockscout --verifier-url 'http://localhost:8201/api/chains/31337/etherscan?'`
    成功；契约页显示源码、ABI 与 "Local compile — bytecode
    matched"（1280px 与 390px，无 console 错误）。
  - ✓ `forge script --broadcast --verify` 经 foundry.toml
    `[etherscan] 31337 = { key = "any", url = … }` 成功。
  - ✓ `hardhat-verify --network localhost` 成功（硬编码 `apiKey` 即可）。
  - ✓ 错误的编译器版本返回 Etherscan 格式的 `status: "0"` 失败，HTTP
    200，不是 500；`vyper-json` 同样诚实返回 NOTOK。
  - ✓ 配置 `ADMIN_TOKEN` 后错误的 key 被拒（curl 与 hardhat 均得到
    `Invalid API Key`，HTTP 200 信封），正确的 `apikey`
    通过；`forge --verifier etherscan` 从 foundry.toml 配置读取 key 后通过。
- **实现记录（2026-12-24）**：
  - 最终路径：`/api/chains/:chainId/etherscan`，`GET` 与 `POST`
    走同一分发（`module`/`action`
    先查 query 再查解析后的表单正文）。实测 wire 形状（forge 1.7.1 /
    hardhat-verify 2.0.13）：POST 的 `module`/`action` 和 `checkverifystatus` 的
    `guid` 在 `application/x-www-form-urlencoded`
    正文里，不是在 query；`forge script` 的 `getsourcecode` 用 GET query 并带
    `apikey`。因此"query 优先、正文兜底"的读取方式同时满足两种客户端。
  - `apikey` 位置：hardhat 把它放在 `getsourcecode` query 与 `verifysourcecode`
    正文；forge 的 `blockscout`/`custom` 验证器（1.7.1）完全不发送
    `apikey`，配置了 `ADMIN_TOKEN` 时需用
    `--verifier etherscan --verifier-url ...` 加 foundry.toml `[etherscan]` 的
    `key`（实测通过）。`docs/INSTALLATION.md` 记了已验证的写法。
  - 两种客户端默认都发 `codeformat=solidity-standard-json-input`，`contractname`
    为 `src/Counter.sol:Counter` 这类完全限定名，`compilerversion` 带 `v`
    前缀；`constructorArguements` 接受并忽略。`solidity-single-file`
    只在单测覆盖。
  - `adminTokenMatches(provided)`
    从现有中间件抽出（未配置时返回 true 的 opt-in 语义；`requireAdminToken`
    的 fail-closed 行为不变）。读取与轮询动作不设限流，`verifysourcecode` 用与
    `verify/compile` 同名的 `contract-verify` 桶（3/min·1，超限为 429
    JSON，不是信封）。
  - `verify.ts` 未改，落库与回读序列在 `etherscan.ts`
    里是一份等价副本（与 verify/compile 相同：clearCache →
    saveLocalCompileVerification → 非致命回读）。
  - `getsourcecode` / `getabi` 直接调用
    `getContractSource`，冷地址会触发 Sourcify/Routescan 查询加
    `eth_getCode`：冒烟里 hevm 作弊码地址 0x7109…
    1.8 秒返回未验证记录；`forge script`
    会对每个广播合约（包括脚本作弊码地址）先查 `getsourcecode`。未做缓存层优化。
  - 未做：多文件 `SourceCode` 未按 Etherscan 的 `{{…}}`
    双花括号包裹（输出纯 JSON；hardhat 只检查非空，forge 流程不读该字段）；`getabi`/`getsourcecode`
    未填充 `Proxy`/`Implementation`（恒为 `'0'`/`''`）；`getcontractcreation`
    的构造参数为空串。

### 8.2 构建产物自动验证（已完成，2026-12-24）

- **目标**：本地链上 `forge create` 或 `hardhat run`
  部署后，无需粘贴，explorer 自动识别并显示源码、ABI、存储布局。
- **证据**：Ethernal 的插件 / CLI 自动拾取 ABI 和源码；Xylem 挂载
  `out/`、`artifacts/`
  并以链上字节码门控；Blockscout 的 eth-bytecode-db 按字节码自动验证。
- **现状**：三个面板都是手工提交——`SourcifyVerifyPanel`（metadata.json + 源文件，经后端提交 Sourcify）、`CompileVerifyPanel`（Standard
  JSON input 或 Hardhat
  build-info，本地编译比对）、`ManualVerifyPanel`（本地信任标记）。没有从本地产物目录自动发现，也没有工具链直连。
- **设计**：
  - 第一步（S）：`CompileVerifyPanel` 接受 Foundry 的
    `out/<Contract>.json`。Foundry 产物不含源码正文，只有 `metadata.settings`
    和源文件哈希，所以要同时让用户选项目根目录，再读 `src/**` 拼出 Standard JSON
    input。`SourcifyVerifyPanel` 已有"metadata.json + 源文件"的组装逻辑可复用。
  - 第二步（M）：配置项
    `ARTIFACT_DIRS`（逗号分隔的目录，启动时扫描，另给一个手动重扫的端点）。服务端把每个产物归一成编译请求：Hardhat 取
    `build-info/*.json`；Foundry 取 `out/*.json` 并按 `foundry.toml` 的
    `src`、`lib`、remappings 解析源文件。路径必须落在配置目录内（沿用
    `resolveContainedSourcePath` 的防护）。
  - 链匹配：产物不含链 id。对每个候选链 `eth_getCode`，与编译出的 runtime
    bytecode 按现有的 auxdata 剥离档位比对；都不匹配就报告"未找到匹配的部署"，绝不写入。
  - 来源标记（决策 1）：新增 `verificationSource: 'artifact'`。按 ADR-0006 扩展
    `src/types/contractSource.ts` 的 `VerificationSource`、`ContractInfoCard`
    的来源 chip 和其他穷举该联合类型的地方；取代顺序建议与 `local-compile`
    同级——比对通过即持久化并清空来源缓存。
- **诚实度**：只有字节码比对通过才写入；`matches-metadata-only`
  档沿用现有 tier 的展示。
- **风险**：`lib/`
  依赖和 remappings 的解析是 Foundry 侧最复杂的部分。第二步先支持依赖都在同仓
  `lib/` 的项目，其余提示改用 8.1。
- **验收**：
  - ✓ Anvil 上部署后以 `ARTIFACT_DIRS=./out`（并加 Hardhat
    `artifacts/build-info`）启动：Foundry `Counter`（含 `lib/`
    remapping 依赖）与 Hardhat `HHCounter` 均在启动扫描里以 `exact`
    档落库，契约页 VERIFIED + "Build artifact — bytecode matched"，源码树可切到
    `src/Counter.sol`。
  - ✓ 未匹配的产物（`UnDeployed`、`Helper`）不落库，ops 页 Artifacts 卡片列出
    `unmatched` 与原因"no matching deployment found on chain(s) 31337"。
  - ✓ 目录越界：伪造 `../outside.sol` 源码键的产物得到 `error` 项"source path
    rejected …"，不落库；单测另覆盖绝对路径与 `solidity-single-file` 场景。
  - ✓ 重复扫描：第二次 `POST /api/ops/artifacts/rescan` 服务端 `durationMs`
    从启动的 1481ms 降到 17ms/14ms，两张已验合约的 `verifiedAt`
    不变；单测断言编译与写入各只调用一次。
  - ✓ `CompileVerifyPanel`：真实浏览器上传 Foundry
    `out/Counter.sol/UnDeployed.json`
    加项目目录（`webkitdirectory`），2/2 源文件解析、去掉
    `compilationTarget`、自动填合约名与编译器，提交后
    `verified`（`local-compile`）；随后重扫把它标为 `already-verified`（"already
    verified via local-compile"），不覆盖。
- **实现记录（2026-12-24）**：
  - 后端：`src/services/ArtifactVerifyService.ts`（1538 行；扫描、归一化、匹配、落库、摘要）、`CompileVerifyService.compileForVerification`（一次编译返回全部合约；`verifyByCompilation`
    改为调用它，行为与既有测试不变）、`ContractSourceService.saveLocalCompileVerification`
    增加 `verificationSource` 参数 +
    `getStoredSource`（仅查库）、`src/types/contractSource.ts` 加
    `'artifact'`、`src/server.ts` 在 listen 回调里
    `void artifactVerifyService.startupScan()`、`src/routes/ops.ts` 加
    `artifacts` 段与 `POST /ops/artifacts/rescan`（`ops-artifacts-rescan`
    4/min·2）、OpenAPI `ops.ts`。
  - 前端：`src/services/opsSummary.ts` 类型与
    `rescanArtifacts`、`src/views/Ops.tsx`
    的 Artifact 卡片（计数、目录、条目状态/原因/链路、重扫按钮与 403 管理员提示，`buildOpsDiagnostics`
    增加 `artifacts` 段）、`ContractInfoCard` 的 `artifact`
    chip、`CompileVerifyPanel`
    的产物 + 源码目录选择器（元数据来源键直接匹配、显式 `remappings`、猜测的
    `lib/<name>/src/`，第一个后缀匹配胜出）。
  - 候选链：恒含 31337，加 `user_rpc_configs` 与
    `custom_chains`；候选地址来自同项目根的 Foundry `broadcast/**/*.json`（按
    `chain` 字段）与链上创建交易扫描（仅 `latest ≤ 10_000`
    的链，扫最近 500 块，每链最多 100 个地址）。链 RPC 失败进
    `chainErrors`，DB 读不到候选链进 `scanError`。
  - 取代/保留顺序：已有 `sourcify` / `local-compile` / `artifact` 验证不覆盖，记
    `already-verified`；`manual` 或未验证则写入
    `artifact`。指纹（路径+mtime+size）复用：`skipped`
    直接复用，已匹配项回查 DB（删行或新部署会重新验证），`unmatched`/`error`
    重评（编译结果仍 memo 化）——避免 `forge create` 之后永久停在 unmatched。
  - 发现的细节：Foundry 1.7.1 的 `out/build-info/*.json` 只有
    `{id, language, source_id_to_path}` 没有
    `input`，所以 Foundry 走产物 + 磁盘源文件，Hardhat 走 build-info（`solcLongVersion` +
    `input`）；Foundry 元数据 `settings.compilationTarget` 不是合法的 Standard
    JSON `settings` 键，构造输入时按白名单剔除，改由 `contractName` 传
    `file:name`。多文件契约的默认展示文件是字典序第一个源文件（`SourceCodeViewer`
    既有行为），源码树可切换。
  - 没做到的：候选链不含未配置 RPC 的主网（大链不走链上扫描，只靠 broadcast 文件）；`lib/`
    里需要复杂 remapping 的项目失败时给 `error` 原因，提示改用 8.1；B 的
    `CompileVerifyPanel` 未做浏览器端对 `context:prefix=target`
    remapping 的实测（单测覆盖）；全量构建 `pnpm build` 未跑。

### 8.3 本地节点控制台（已完成，2026-12-24）

- **目标**：对 Anvil / Hardhat 节点提供可视化控制——账户与 impersonation、余额 /
  nonce / code / storage 写入、挖矿模式与时间、快照 / 回滚、交易池 drop /
  replace、重置。
- **证据**：Rivet（改余额 / nonce、模拟身份、自动挖矿开关）；Anvil
  DevNet（setCode、存储写入、快照、时间旅行）；lazyevm、local-evm-studio 等小项目。
- **现状**：只有 anvil 链常量和重置检测（`ChainResetBanner`、`src/services/chainReset.ts`）；`anvil_`、`hardhat_`、`evm_mine`
  零命中。钱包写入走 `src/util/wallet.ts` 的 `eth_sendTransaction`。
- **设计**：
  - 链内新路由 `/chain/:chainId/dev`（名称待定）。探测：`web3_clientVersion`
    含 anvil / hardhat，或 `anvil_nodeInfo`
    成功，才显示入口；直达时显示"不是开发节点"。
  - 实现用 viem 的 `anvilActions` /
    `hardhatActions`（`viem/actions`，动手前确认当前 viem 版本的导出面）和
    `evm_*` 方法。
  - impersonation 与 `eth_sendTransaction`
    写入路径衔接：impersonate 之后可以直接在合约 Write 面板以该账户发送。
  - 快照清单只存浏览器本地（节点不返回快照列表），注明"本浏览器记录"。
  - 重置和 revert 必须二次确认（haze-ui `Dialog` 的 `open` 传 `useControl`
    返回的 Control，见 AGENTS.md 不变量 11），并衔接现有的 dev-chain
    reset 清缓存流程。
- **诚实度**：纯 `live`；每个操作显示节点返回或错误，不做"看起来成功"。
- **约束**：新页面要进路由表（集成者接线）、`docs/ARCHITECTURE.md` 和
  `dataCoverage.ts`。
- **验收**：
  - ✓ Anvil 1.7.1：`setBalance` 0x…1234 → 7.25 ETH 后地址页余额实时显示 7.25
    ETH；impersonate 后 Write 面板（`dev-send-account` 选中 0x…1234）经
    `eth_sendTransaction` 发出 `increment()` 成功，链上
    `number()=1`、该账户 nonce 1、收据 status true；快照 → 挖块 →
    revert 后区块回退且页面头部与快照清单同步刷新；automine 关闭 → 写入面板发交易 →
    Dev 页池子列出该 pending 交易 → Drop 确认后池子清空；interval
    1000ms 后区块推进、Stop 后停住；`evm_increaseTime`
    结果可见；Reset 确认后 head
    #0、清掉 1 条合约缓存、浏览器本地快照与 impersonation 列表清空。
  - ✓ Hardhat 2.22.17：探测为 `hardhat`（20 个账户）；setBalance /
    impersonate（Hardhat 的 `eth_accounts`
    不含 impersonated 地址，由浏览器本地列表合并显示）；impersonate 后 Write 面板发送成功（pending）；`txpool_content`
    不支持 → 池子卡片诚实显示 "This node does not list its pending
    pool"，改用 drop-by-hash 确认后 "Dropped 0x3dc7… from the
    pool"；snapshot/revert、mine 2、interval 400ms（head
    3→8）、Reset 全部成功；390px 无横向溢出、无 console 错误。
  - ✓ 非开发链：chain 1 的 RPC 指向 mock
    Geth（`web3_clientVersion = Geth/v1.14.0-stable`）→ `/chain/1/dev` 显示 "Not
    a local dev node" +
    clientVersion，导航栏不出现 Dev；Hardhat/Anvil 链才显示 Dev 入口。
- **实现记录（2026-12-24）**：
  - 文件：`src/services/devNode.ts`（905 行：`devRpc`
    8s 预算/错误分类、探测缓存 30s、方法映射与回退、浏览器本地快照/impersonation 列表、池子解析、reset）、`src/views/Dev/*`（页面、Node/Accounts/Snapshots/Pool/Reset 卡片、确认 Dialog）、`FunctionCallForm`/`ContractInteract`
    的 "Send via node"、`NavLinks` 条件 Dev 入口、路由表
    `/chain/:chainId/dev`、`dataCoverage`（live）、`storageKeys`
    新前缀与清单、`docs/ARCHITECTURE.md`。
  - viem 2.56.9 没有 `viem/anvil` / `viem/actions`
    的 anvil 动作导出（动手前已确认），因此统一走
    `client.request({ method, params })`
    的裸 RPC 层，错误链按 code/message 分类。
  - 实测方法差异（真实节点）：Hardhat 用 `-32004`、Anvil 用 `-32601`
    表示方法不支持；Hardhat 不支持 `hardhat_setAutomine`（用
    `evm_setAutomine`）、`txpool_content`、`anvil_getIntervalMining`；Anvil 的
    `anvil_setIntervalMining` 单位是**整秒**（小数被 `-32602`
    拒绝，`anvil_getIntervalMining` 返回秒或 null），而 Hardhat 的
    `evm_setIntervalMining`
    是毫秒——服务层统一以毫秒为契约：Anvil 向上取整到整秒转换，getter 秒→毫秒、null 视为 off；Hardhat 无 getter
    → UI 显示 "unknown — node does not report it"。
  - 浏览器冒烟抓到的两处问题并修掉：revert 成功后只刷新快照清单不刷新 head/accounts（现在
    `onReverted`
    触发 head/accounts 刷新）；初始冒烟里 400ms 在 Anvil 上实际是 400 秒（见上的单位修正）。
  - 快照清单存浏览器 localStorage（`be:devSnapshots:<chainId>`），页面注明"THIS
    BROWSER
    only"；revert 会删掉该快照及其之后的所有快照，保留更早的。impersonation 列表同样存浏览器本地（`be:devImpersonated:<chainId>`），供 Write 面板与 Hardhat 账户合并使用；reset 时两份列表都清空并调用
    `acknowledgeChainReset(chainId, newHead)` +
    `clearChainCachedData(chainId)`（后端离线时 reset 仍成功，`clearError`
    如实显示）。
  - Hardhat 的 pending 池无法列出（`txpool_content` 不支持），drop-by-hash 用
    `hardhat_dropTransaction`（确认框后执行）；Anvil 池子行支持 Drop /
    Replace（replace 用同 nonce、+20% maxFee / +10%
    priority 的 EIP-1559 重发，节点拒绝时原文显示，创建类交易不提供 replace）。
  - 候选链与导航：`useDevNode` 每链缓存 30s；NavLinks 仅在 `status === 'dev'`
    时渲染 Dev 按钮；页面探测走 `probeDevNode`
    直接调用（失败可 Retry，清缓存后重探）。非开发节点的直达页显示 clientVersion 与指引。
  - 没做到的：没有给 Hardhat 实现池子列出（节点不支持）；替换交易对 legacy（gasPrice-only）pending
    tx 以 EIP-1559 重发并在 UI 注明；浏览器本地列表不跨设备；无自动轮询（interval 挖矿期间头部显示需点 Refresh 或在任一操作后刷新）；`pnpm build`
    未跑。

## 9. P1

### 9.1 地址历史索引源产品化（已完成，2026-12-24）

- **目标**：主网类链的地址交易历史从"启发式 + 深扫"扩展到"可选的外部索引源"，并能在应用内配置。
- **证据**：所有同类都有完整历史（自建索引或 `ots_`
  原生索引）；本项目的地址路由声明为 `discovered`。
- **现状（之前）**：`INDEXER_TX_APIS`
  是纯环境变量（`src/config/indexedSources.ts`）。后端 `AddressService`
  在配置了该链时调用
  `fetchIndexedTransactions`（`src/services/IndexedTxService.ts`），只取第 1 页（最多 200 行）；失败回退启发式。两种方式的数据级 coverage 都是
  `partial`，索引源结果带 `source: { kind: 'indexer', host }`——但
  `/transactions` 路由此前没有把 `source` 透传给前端。
- **设计**：
  - (a) 每链索引源存 DuckDB（表 `address_index_sources`，沿 `user_rpc_configs`
    的配置表模式，迁移 0023）+ REST（opt-in 层）+ 地址页 Transactions 标签里的
    **Add index source**
    入口（`IndexSourceControl`：当前源状态、目录建议、显式同意提示、自定义 URL、移除）。
  - (b) 内置一份免 key 公共源目录（`src/config/indexSourceCatalog.ts`：Blockscout 公共实例 6 链、Routescan 免 key 档 6 个链/网络，共 12 条），只作建议，随包分发的只有目录和清单（决策 5，ADR-0010）；用户点击才启用，启用前明示"地址将发送给
    <host>"。
  - (c) 添加时探测端点可用性：`POST /api/index-sources` 先以
    `module=account&action=txlist` 探测（可带当前查看的地址作为探测地址），失败
    `422 probe_failed` 且不写库。
  - (d) 翻页：实时向外部源请求对应页，不落库（决策 2）。本波不做，先观察 (a)(b)(c) 的用量。
- **诚实度**：外部索引的覆盖面无法由我们验证，页面级别仍是
  `discovered`，徽章标注来源 host。接入索引源绝不升为 `complete`（`complete`
  只来自创世锚定的深扫，ADR-0002）。外部索引历史不落库（决策 2）：没有历史表、没有历史迁移；新表
  `address_index_sources` 只是每链源配置（与 `user_rpc_configs`
  同类，属于设计 (a)）。
- **验收**：
  - ✓ 配置源后地址页历史明显变全，来源可见（"Indexed by <host> — an external
    source… Coverage is partial…"行 + 页面覆盖徽章 detail；`/transactions`
    响应透传 `source`）。
  - ✓ 源故障时回退启发式，页面标明（`indexerFallback: { host }` + "External
    index source <host> failed — showing heuristic RPC results
    instead." 警告 + 徽章 detail 点名失败 host）。
  - ✓ 未配置时行为与现在完全一致（基线冒烟与既有测试逐步一致；DB 行未配置且无 env 时走原启发式路径）。
  - ✓ 探测失败的源不能启用（422
    `probe_failed` + 不落库；目录条目与自定义 URL 两条入口都验证）。
- **实现记录（2026-12-24）**：
  - 存储：`address_index_sources` （`chain_id`
    PK、`base_url`、`host`、`created_at`、`updated_at`；`src/database/schema.ts` +
    `drizzle/0023_curved_switch.sql`，drizzle-kit 生成并附带 snapshot/journal）。
  - 后端：`src/services/IndexedTxService.ts` 新增共享
    `classifyTxListResponse`（`status "1"` + 数组 → rows；`status "0"` + "No
    transactions found" / 空数组 → honest
    empty，按数据返回空页而不再回退启发式；NOTOK/其他 →
    error）；`src/services/AddressIndexSourceService.ts`（`probe`
    10 秒超时 + 延迟测量、`upsert` 先探测后写库、`created`/`replaced` 保留
    `createdAt`；`listEffective` 合并 DB（`origin: "db"`）与 `INDEXER_TX_APIS`
    未覆盖的链（`origin: "env"`）；`sourceForChain`
    DB 行优先、DB 读失败降级 env；`remove` 返回
    `{ removed, envManaged }`）；`src/config/indexedSources.ts` 增
    `allIndexedTxSources`；`src/services/AddressService.ts` 新增可注入的
    `resolveIndexedSource`（默认 DB → env）并给启发式回退结果（含
    `search-failed`）附加可缓存的
    `indexerFallback: { host }`；`src/routes/addresses.ts` 首次把 `source` /
    `indexerFallback` 透传到 `/transactions` 响应。
  - REST（`src/routes/index-sources.ts`，挂载于
    `/api`）：`GET /index-sources`（有效源 + 目录；`baseUrl` 对不受信来源按
    `rpc-configs` 同款规则脱敏并给
    `urlRedacted`）；`POST /index-sources`（opt-in 管理员 + 5/min·2 限流；校验
    `missing_fields`/`invalid_chain_id`/`invalid_url`/`invalid_address`；探测成功才写库并清地址历史缓存，返回
    `{ success, action }`）；`DELETE /index-sources/:chainId`（200 /
    `404 not_found` / `409 managed_by_env`；清缓存）。OpenAPI 新增
    `Index Sources`
    tag 与三条路径，`docs/API.md`、`docs/CONFIG.md`、ADR-0010、README、CHANGELOG 同步。
  - 前端：`src/services/indexSources.ts`（REST + `useIndexSources`
    查询钩子）；`src/views/Address/IndexSourceControl.tsx`（状态行 db/env/none、目录建议（名称 —
    host、限速说明、同意句、Enable）、自定义 URL 表单与 "Test &
    enable"、忙碌态、行内错误、仅 DB 源可 Remove）；`src/views/Address/index.tsx`（挂载控件；索引/回退提示；索引结果不再显示启发式部分历史警告，空结果提示 "No
    transactions reported by
    `<host>`."；onChanged 清前端地址查询缓存并 refetch）；`src/views/Address/coverage.ts`（外部索引 →
    `discovered` detail 点明 host 与"无法本地验证完整性"；回退 → `partial`
    detail 点名失败 host 与窗口）。
  - 冒烟（Anvil 1.7.1 + 一次性 DuckDB + 本地 mock Etherscan 索引源
    `127.0.0.1:14001`，另用真实 Routescan 免 key 端点）：基线 2 笔启发式交易 + 启发式警告；添加自定义源（同意提示 → 探测成功）后 3 行（含 1 笔只有索引源知道的旧交易）+
    "Indexed by 127.0.0.1:14001 … Coverage is
    partial" + 启发式警告消失；刷新后配置持久（DuckDB）；错误路径探测 → 行内
    `Endpoint probe failed: HTTP 404` 且已存源不变；mock 返回 NOTOK
    → 刷新后回退为 2 行启发式 + 回退警告 + 徽章 detail 点名失败 host；移除后回到基线并刷新仍为启发式。Chain
    1 目录页：Blockscout /
    Routescan 两条建议与同意句可见；真实 Routescan 探测成功并落库，地址页显示 10 行主网结果与 "Indexed
    by
    api.routescan.io" 部分覆盖说明；Blockscout 探测失败（`fetch failed`）且未替换已存源。`INDEXER_TX_APIS`
    独立实例：`GET` 显示 `origin: "env"`，`DELETE` 返回
    `409 managed_by_env`，地址历史走 env 源（`method: "indexed"`）。脱敏：回环来源给完整
    `baseUrl`，不受信 `Origin` 得到 `https://api.routescan.io/…` +
    `urlRedacted: true`。1280px 与 390px（面板展开）无横向溢出，31337 流程无 console 错误。
  - 没做到的：翻页（(d)）未做——外部源只取第 1 页（≤200 行），分页仍在前端切片；真实主网大地址的长时间稳定性、公共源限速触发的 429 重试未专门压测（失败即回退并标明）；`INDEXER_TX_APIS`
    与 DB 行同链时 DB 优先只有单测覆盖；备份/恢复未纳入索引源配置。

### 9.2 读合约：一次读全部 + 未验证 ABI 推断（已完成，2026-12-24）

- **证据**：Etherscan、Blockscout、Otterscan 都一次渲染全部 getter；Otterscan 对未验证合约用 WhatsABI 并带显式警告。
- **现状（之前）**：`ContractInteract.tsx` 是逐函数表单；`src/util/multicall.ts`
  已有 Multicall3 地址和结果窄化器；`evmole` 已是依赖（后端
  `StorageLayoutService` 用它取布局）。
- **设计**：Read 区用 Multicall3 的 `aggregate3`
  一次读全部零参 getter，失败的逐项显示原因。未验证合约在浏览器用 `evmole` 的
  `contractInfo(code, { selectors: 'abi' })` 推断 ABI，标 guessed
  chip。推断出的 ABI 不含状态可变性，所以在 Write 面板使用推断 ABI 前必须经过
  `scanAbiRisks`（`src/util/abiRiskScan.ts`）的风险提示。
- **验收**：
  - ✓ 20 个 getter 的合约一次 RPC 完成（请求计数测试 + 真实 Anvil 21 个 getter
    1 次 `aggregate3` 请求）。
  - ✓ 任一 getter revert 不影响其他（`reverting()` 失败显示
    `nope`，其余 20 个成功）。
  - ✓ 未验证合约显示 guessed 标记（25 个函数全部带 guessed
    chip + 横幅 + 风险扫描）。
  - ✓ 浏览器冒烟（开发栈与生产构建两套，1280px / 390px）。
- **实现记录（2026-12-24）**：
  - 读全部：`src/util/readAllGetters.ts` 直接编码 Multicall3 `aggregate3`
    并只发一次 `client.call`（不依赖 viem 的 `multicall`
    分块/解码）；逐项解码返回数据或 revert 原因（`Error(string)` / `Panic` /
    ABI 自定义 error / 原始 hex
    ≤74 字符）；guessed 或无 outputs 的 getter 保留原始 hex。Multicall3 不存在（`eth_call`
    返回 `0x`，例如未 fork 的新 Anvil）时回退为逐项
    `eth_call`（并发 4），`mode: 'individual'` 上报实际请求数。
    `src/views/Contract/ReadAllGettersPanel.tsx`
    显示按钮、模式说明（`Read in 1 Multicall3 request (aggregate3)` /
    `Multicall3 unavailable — read individually with N RPC calls`）、逐行结果/原因、失败计数与区块过期提示；`ContractInteract.tsx`
    的处理函数把逐项结果写进与手动 Query 相同的 `results` / `errors`
    键（`<signature>-[]-<block>`），展开函数卡片即可看到同一结果。Write 过滤下隐藏面板。
  - ABI 推断：`src/util/inferredAbi.ts` 用动态 `import('evmole')` 跑
    `contractInfo(code, { selectors: true, arguments: true, stateMutability: true })`
    （只保留 `dispatch: 'abi'`；selector 归一化为
    `0x`+8 位小写），`buildInferredAbi`
    再把结果与现有 openchain 签名查询（`useSignaturesBatched`）合并：解析到的 name/输入类型优先（支持 tuple/array 规范类型解析成 viem
    components），未解析的以 selector
    hex 作函数名、evmole 参数类型作输入，outputs 恒为空。`src/views/Contract/useInferredContractAbi.ts`
    对目标地址（proxy 实现视图用实现地址）取字节码并推断；
    `ContractInteract.tsx`
    在有效 ABI 无条目时进入推断模式：横幅给出已解析 name 数量、`scanAbiRisks`
    的名字级风险旗标（Pausable /
    Ownership 等）、存在 write 时的 guessed-write 风险提示。
    `ContractTabPanels.tsx` 不再在 Interact 标签拦截无 ABI 情况（ABI /
    Events 标签仍保留 custom ABI 粘贴提示）；推断失败/无字节码时保留 "Contract
    ABI not available" 文案并说明原因。
  - 原始 selector 调用：`src/util/guessedCalls.ts` + `castCommand.ts` /
    `viemScript.ts` /
    `functionSelector.ts`：guessed 函数用记录的 4 字节 selector 加
    `encodeAbiParameters` 拼 calldata（绝不哈希占位函数名）；raw 读走 `eth_call`
    返回原始 hex，raw 写入模拟走 `eth_call` +
    `eth_estimateGas`（支持 value/from/stateOverride）；cast/viem 复制脚本改用 calldata 形式；`getFunctionSelector`
    优先返回记录的 selector。`FunctionCallForm.tsx` 增加 guessed chip、guessed
    write 警告与 raw-hex 结果说明。
  - 类型面：`src/types/storage-layout-fetcher.d.ts` 的 `declare module 'evmole'`
    补齐 selectors/arguments/stateMutability 选项与返回类型（去掉
    `any`），因此暴露了 `StorageLayoutService.ts`
    里 evmole 十六进制 slot 字符串与
    `StorageMember.slot: \`${number}\``的旧有宽窄不匹配（旧`any` 掩盖）——在该调用点加了一行带注释的断言，未放宽全局类型。
  - 验证：`tests/unit/readAllGetters.test.ts`（20，含真实 viem 传输层请求计数：20
    getter 恰好 1 次
    `eth_call`、revert 隔离、Multicall3 缺失回退、并发 ≤4、guessed
    raw）；`tests/unit/inferredAbi.test.ts`（16，含 MiniStore 真实 evmole 推断、tuple 解析、签名合并优先级）；`tests/unit/guessedCalls.test.ts`（34）；`tests/unit/util/functionSelector.test.ts`
    扩展；`tests/unit/pages/contractInferredAbi.test.tsx`（5）。真实浏览器冒烟（Anvil
    1.7.1 + `anvil_setCode`
    注入 Multicall3 运行时 + 部署 25 函数 Market 合约，开发栈 + 生产构建）：25/25
    selector 经签名查询解析、Pausable/Ownership 风险旗标、`price()` raw 读返回
    `0x…2a`、`reverting()` 显示 `nope`、`setPrice(99)` 经 "Send via
    node" 广播后链上价格变为 99（selector calldata 正确性端到端）；"Read all
    getters (21)" 在有 Multicall3 时只发 1 个 `eth_call`（`0x82ad56cb`
    aggregate3）、20 成功 + 1 失败 `nope`；移除 Multicall3 后提示
    `Multicall3 unavailable — read individually with 21 RPC calls`
    且结果不变；粘贴 custom ABI 后横幅消失、同一按钮解出 `price() 99` /
    `name() Market` 并回填卡片结果；390px 无横向溢出；生产构建加载惰性
    `evmole-*.js` + `evmole_bg-*.wasm` （各 200）后同样工作，无 console 错误。
  - 与计划的偏差 / 没做到的：实际 evmole 0.9.3 API 是
    `{ selectors: true, arguments: true, stateMutability: true }`（不存在
    `selectors: 'abi'`），且它**会**给出状态可变性但属静态推断、不提供函数名与返回类型——因此名称/参数类型由 openchain查询补全、返回数据保持原始 hex；可变性保留 guessed 并在写入前展示
    `scanAbiRisks`
    提示（计划中"不含状态可变性"的描述已按实际 API 修正）；unresolved
    selector 仍以 `0x<selector>` 可读可写；evmole 对 tuple 参数会低估（实测
    `(uint256,address)` 报成
    `uint256`），有签名查询结果时以签名类型为准；P2 的 ERC-165 接口徽章不在本项（依赖项）。

### 9.3 代理解析补齐与冲突告警（已完成，2026-12-24）

- **证据**：Blockscout 另有 clone-with-immutable-args、resolved_delegate_proxy、master_copy 等模式，并上报
  `conflicting_implementations`（代理伪造攻击之后加的 PR #12846）。
- **现状（之前）**：浏览器侧 `resolveProxyImplementation.ts` 的顺序是 1167 字节码 →
  EIP-1967 实现槽 → EIP-1822 槽 → Beacon 槽 →
  Beacon 字节码，首个命中即返回。后端 `mapSourcifyProxyType`
  把 Sourcify 的代理类型映射成 9 种 `ProxyType`，用 `implementation()` /
  `masterCopy()` 读取实现，最多解析 5 层。
- **设计**：
  - (a) 采集全部信号后再判定：出现多个不同的实现地址时并列展示并警示，不取第一个。
  - (b) getter 调用失败的 Safe / 最小代理回退读槽 0。
  - (c) 带不可变参数的 Clone：与候选实现的 runtime
    code 取最长公共前缀匹配，标 inferred。
  - (d) EIP-7702 委托账户（code 为 `0xef0100` 加地址）提供"按委托实现读取"。
- **验收**：
  - ✓ OpenZeppelin 的几种代理、Gnosis
    Safe、Beacon、Diamond 在 Anvil 上的浏览器冒烟（见实现记录）。
  - ✓ 伪造的双信号合约显示冲突警示（两种：1967 槽 + 1822 槽；1167 字节码 + 1967 槽）。
  - ✓ 无冲突时结果与现在一致（原有 4 个浏览器扫描用例的结论文本/链接不变，只多了槽探测次数）。
- **实现记录（2026-12-24）**：
  - 共享信号采集：`src/util/proxyDetection.ts` 新增 `detectProxyOnChain(client, address, options)` 与纯判定
    `resolveProxySignals(signals)`、`detectedProxyImplementations(detected)`；解码器
    `decodeCloneWithArgs`（OZ 5.1 EIP-1167 stub + 参数、Solady、wighawag）、`decodeEip7702Delegate`、
    `looksLikeSafeProxy`、`normalizeFacetAddresses`；新常量 `ZEPPELINOS_IMPLEMENTATION_SLOT`、
    `SAFE_SINGLETON_SLOT` 与 getter/loupe 选择器。浏览器 `resolveProxyImplementation.ts` 与后端
    `ContractSourceService._detectProxyImpl` 共用同一采集器（后端保留 `isContractAddress`
    候选校验与 beacon 失败回退 beacon 地址的旧行为）。
  - 采集的信号（并行）：EIP-1967 实现槽、EIP-1967 beacon 槽（+ beacon `implementation()`）、ZeppelinOS
    槽、EIP-1822 PROXIABLE 槽；字节码 EIP-1167 精确匹配、CWIA 前缀模板（`inferred: true`）、EIP-7702
    委托、beacon 前缀；`implementation()` / `masterCopy()` getter（仅字节码含 selector 时探测）；Safe
    形态或 getter 失败时回退读存储槽 0；`facetAddresses()` loupe（Diamond facets）。
  - 冲突判定：不同信号的实现地址集合互不相交即冲突（地址相同或 Diamond facet 与其他信号有交集不算冲突）；冲突时
    `conflicts` 列出全部候选（按既有优先级排序），浏览器 `ProxyDetectionCard` 用 `role=alert` 警告（`Conflicting
    implementations — on-chain signals disagree…`）逐条并列候选链接、不再展示单一 Implementation；后端返回/持久化
    `conflictingImplementations`（迁移 0024 `contract_sources.conflicting_implementations`，
    `saveProxyInfo` 同时保存 `implementationAddresses` 与冲突列表），`ContractInfoCard` 同样警告并列候选；
    `traceAbi` 改用 `detectedProxyImplementations` 尝试全部候选（上限 10），MCP `get_contract` 透传冲突列表。
  - kind → ProxyType 映射：eip1967→transparent、eip1822→uups、beacon、eip1167、diamond、gnosis-safe、
    zeppelinos、eip7702（新 `ProxyType` 成员）、implementation-getter→unknown；`masterCopy()`
    getter 现在报 `gnosis-safe`（此前为 `unknown`，测试已更新）。
  - EIP-7702「按委托实现读取」：`getContractSource` 未验证分支遇到 `0xef0100` 设计器时解析委托合约，返回
    `isProxy: true, proxyType: 'eip7702', implementationAddress: delegate, implementationContract`;
    Contract 页显示 "EIP-7702 Delegation" 徽章，Interact 默认按委托实现读取（未验证委托走 evmole 推断的
    委托 ABI，调用仍发往被委托地址）；地址页显示 "Read via delegate →" 链接与 "EIP-7702 Delegated Account"
    Proxy Type 行。
  - 偏差 / 没做到的：计划 (c) 写的"与候选实现的 runtime code 取最长公共前缀"在 CWIA 场景不可行（CWIA
    stub 内嵌实现地址、尾部才是不可变参数，没有候选实现注册表），实际按 OZ/Solady/wighawag 已知模板前缀匹配并标
    `inferred`；证据里提到的 `resolved_delegate_proxy` / `ERC-7760` 不在设计条目内，未加；Sourcify
    已验证代理仍直接采用 Sourcify 的 `proxyResolution`（不额外做链上冲突比对）；冲突状态下 Contract 页的
    `isProxy`/Diamond 视图切换仍以主信号为准（两张卡片都并列警示，但页面级代理 affordance 未改）。
  - 冒烟（Anvil 1.7.1 + 一次性 DuckDB 开发栈）：EIP-1967 代理、Beacon 代理 + `implementation()`、EIP-2535
    Diamond（`facetAddresses()` 两个 facet）、Safe v1.3.0 / v1.5.0（`masterCopy()` getter）、Safe v1.0.0（槽
    0 回退）、EIP-1167 精确 clone、OZ/Solady/wighawag CWIA（`inferred` 徽章）、伪造 1967+1822 与 1167+1967
    双信号（冲突警示 + 两个候选链接）、EIP-7702 委托账户（地址页 "Read via delegate →"，Contract 页
    "Read as Proxy" 经委托查询 `totalSupply()` 返回 `0x67932` = 424242）；1280px 与 390px 无横向溢出，无 console
    错误。后端冲突持久化由单测覆盖（Anvil 上本页的本地验证路径不触发 `enhanceWithProxyInfo` 的 detectProxy）。
  - 测试：`tests/unit/util/proxyDetection.test.ts` 55 例（新增解码器 / 冲突判定 / diamond / inferred）；新
    `tests/unit/pages/proxyResolver.test.ts` 24 例；`contractSourceService.test.ts` 扩展（EIP-1822 / CWIA /
    7702 / Diamond / 冲突 / 槽 0 回退 / 持久化往返 / 7702 委托源解析）；`contractPage.test.tsx`（冲突、推断、diamond、
    7702、Safe 与 ContractInfoCard 冲突）、`traceAbi.test.ts`（冲突与 facet 候选）、`addressPage.test.tsx`
    （Read via delegate 链接与 EIP-7702 行）更新。

### 9.4 MCP 工具面（已完成，2026-12-24）

- **证据**：Etherscan 免 key 17 个工具（多出 internal txs、token
  transfers、ENS、logs、gas oracle）；Tenderly 60 个；Blockscout 16 个但仅托管。
- **现状（之前）**：12 个只读工具（见
  `docs/MCP.md`），没有 trace、logs、gas、token 类。
- **设计**：全部只读，复用已有能力——`trace_transaction`（复用 7.3 的
  `traceDecode`）、`get_transaction_logs`、`get_state_changes`（7.1 之后）、`find_failures`（一笔交易内失败帧的列表）、`get_internal_transactions`、`get_token_transfers`（窗口扫描）、`get_gas_oracle`（feeHistory
  → safe / proposed /
  fast）、`resolve_ens_name`。MCP 永久只读（决策 4）：写入类和节点控制不进 MCP。
- **验收**：
  - ✓ 工具集从 12 个扩到 20 个，全部
    `readOnlyHint: true`（`tests/unit/mcpServer.test.ts`
    断言完整名单与只读标注）；`docs/MCP.md`
    工具表与诚实度契约同步；新增 ADR-0009 把"永久只读"写成长期规则。
  - ✓ 协议级单测：`mcpTraceTools.test.ts` 35 例（trace / logs / state changes /
    find failures / internal txs 与 4 个纯 helper）、`mcpChainTools.test.ts`
    24 例（token transfers / gas oracle / ENS）、`mcpTraceAbiRest.test.ts`
    17 例（缓存、代理实现候选、后端不可达、25 地址上限、错误不缓存）、`mcpRpc.test.ts`
    新增 9 例（6 个新 gateway 方法的 JSON-RPC 形状）。
  - ✓ 真实 MCP stdio 端到端（Anvil 1.7.1
    `--steps-tracing` + 一次性 DuckDB 的后端，探针合约 `Probe` 经 8.1 端点验证为
    `local-compile`）：`tools/list`
    20 个全部只读；8 个新工具逐个断言（见实现记录）。
- **实现记录（2026-12-24）**：
  - 文件：`src/mcp/rpc.ts`（`RpcReader` / `RpcGateway` 新增
    `getBlockNumber`、`debugTrace`、`traceReplay`、`feeHistory`、`ethGetLogs`、`getEnsAddress`，统一经
    `clientRequest` 裸 JSON-RPC）、`src/mcp/common.ts`（从 `tools.ts`
    抽出的共享 helper：`ok` / `fail` / `jsonText` / `jsonSafe` /
    `requireAddress` / `refFrom` / `chainBrief` / `McpDeps`
    等）、`src/mcp/traceAbiRest.ts`（后端 `/source` ABI 解析：60 秒 / 256 条 TTL
    LRU + in-flight 共享，`found` / `missing` 才缓存、错误不缓存；`verified`
    候选 + 未覆盖 selector 时取 `implementationAddress` 候选，标签
    `implementation 0x…`；25 地址上限；后端不可达时提前停止并记入
    `summary.errors`）、`src/mcp/traceTools.ts` +
    `src/mcp/traceHelpers.ts`（5 个追踪类工具与纯 helper）、`src/mcp/chainTools.ts`（3 个链数据工具；token 转移窗口上限 5,000 块、起始分块 1000、`isRetryableChunkError`
    时减半到 10，最小分块仍失败则 partial）、`src/util/tokenTransferDecode.ts`（导出
    `TOKEN_TRANSFER_TOPIC0S`，解码行为不变）、`src/mcp/server.ts`（挂载两个新注册函数并更新 instructions）。
  - 输出约定：全部沿用诚实度词汇——`trace_transaction` /
    `get_internal_transactions` / `get_state_changes` 为
    `live`，`get_transaction_logs` 待打包交易为 `unavailable` +
    `receiptPending: true`，`find_failures` 在无操作码步（`--steps-tracing`
    缺失或节点不支持默认 tracer 而 callTracer 可用）时降级为 `partial` 且
    `pc: null`，`get_token_transfers` 为 `live` / `sampled`（触及 limit，带
    `resumeFromBlock` 与去重说明）/ `partial`（范围持续失败）；每条结果带
    `source`（如 `rpc:debug_traceTransaction(callTracer)`）与
    `note`；整数（wei、gas、nonce、余额）经 `bigintJsonReplacer`
    一律十进制字符串。
  - `trace_transaction`：callTracer 树按前序展平为 `frames`（`index` /
    `parentIndex` / `depth` / `selector` / `inputBytes` /
    `outputBytes`，`includeRawData` 才带 `input` / `output` hex），`decode`
    默认 true 时先 `resolveTraceAbiLookup`（只走 REST，不触碰浏览器 RPC 图）再
    `decodeTrace`，`abiResolution` 回报检查/命中/错误；`maxFrames`
    默认 500（上限 2000）超出记 `truncated`。`get_internal_transactions`
    默认只列带 value 的子帧（`omittedZeroValueFrames` 计数，`includeZeroValue`
    展开全部）。`find_failures` 复用 7.4a `analyzeOpcodeTrace`（选项被拒
    `-32602` 时回退无选项请求；默认 tracer 不支持而 callTracer 可用时用空
    `structLogs` 合成 `partial` 结果）。`get_state_changes` 先 `prestateTracer`
    diffMode，失败回退
    `trace_replayTransaction ['stateDiff']`，两者都不支持才报明确错误。`get_gas_oracle`
    默认 20 块、`[10, 50, 90]` 分位（严格递增校验），safe=最低 / proposed=居中 /
    fast=最高分位，优先级费按块整数平均，`maxFee = 下一块 baseFee + 优先级`，节点无 reward 时
    `rewardsAvailable: false` 且优先级为 null。`resolve_ens_name` 仅 chainId
    1（viem `getEnsAddress`），错误经 URL 脱敏。
  - 端到端实测（Anvil 1.7.1，`run()` 交易 3 帧 / `sendValue` 1 个带值子帧 /
    ERC-20 mint+transfer 两笔 `Transfer` 日志 / `set(42)`
    状态变更）：`trace_transaction` 根帧 `run()`、子帧 `fail(uint256 x=7)`
    revert 文本
    `seven`、`fail(uint256 x=3)`、`abiResolution {addressesChecked: 1, addressesWithAbi: 1, errors: []}`；`decode: false` +
    `includeRawData: true` + `maxFrames: 1` → `truncated: true` 且带 `input`
    hex；`get_transaction_logs`
    `Transfer(from, to, value: "250")`；`get_state_changes`
    3 个账户、存储槽 0 由 `0x2` 变 `0x2a`；`find_failures` 失败帧
    `#1 STATICCALL 0x5fbd…0aa3 0x132e4f3c`、`pc 504 REVERT`、`stepIndex 384`、`totalSteps 660`、`failed: false`；`get_internal_transactions`
    `sendValue` 子帧 `value: 500000000000000000`，`run()`
    默认省略 2 个零值子帧、`includeZeroValue: true`
    列出 2 个 STATICCALL；`get_token_transfers` 窗口 1..6（默认 `toBlock`
    取最新块）1 次请求 2 条 `erc20`（mint 1000、transfer 250），`limit: 1` →
    `sampled` + `resumeFromBlock: 2`，9,001 块窗口 → `isError`；`get_gas_oracle`
    `blocksSampled: 7`、`baseFeePerGasWei: "452182970"`、`rewardsAvailable: true`；`resolve_ens_name`
    非主网 → 明确 `isError`。
  - 没做到的：真实主网 ENS 解析与公共 RPC 的 tracing 行为未在本次冒烟验证（仅 Anvil 本地）；`trace_replayTransaction`
    回退、后端不可达降级、`latest` 等异常分支只有单测；`resolve_ens_name`
    只做正向解析（无反向 address→name）；`get_token_transfers`
    只覆盖 ERC-20/721/1155 标准 Transfer 事件且每次最多 5,000 块；未新增
    `get_balance_changes` 工具（计划清单外）。

### 9.5 元数据：logo、ENS 头像、标签包（已完成，2026-12-24）

- **证据**：Blockscout 有代币图标和公共标签；Otterscan 集成 Kleros；Etherscan 有 Label
  Cloud。
- **现状（之前）**：无代币 logo 渲染，无 ENS avatar（`avatar` 零命中），`BUILTIN_LABELS`
  69 条，标签 API 只有逐地址的 `GET` / `PUT` / `DELETE` 和列表。
- **设计**：可选的"数据包"导入（ops 或 tools 页，用户显式触发，显示来源、数量、许可；随包分发的只有清单，数据由用户触发下载——决策 5）：
  - 代币 logo：TrustWallet assets，存文件缓存。
  - 公共标签：`dawsbot/eth-labels`
    的 CSV。标签要记录来源，以区别内置标签和用户标签；补 CSV 的导入 / 导出。
  - 钓鱼地址集：Forta 的 `phishing_scams`，命中时显示风险警示。
  - ENS 头像：viem 的 `getEnsAvatar`，只在 ENS 名称解析成功处显示。
- **诚实度**：没有安装钓鱼标签包时不显示任何"安全"字样（无数据不等于安全）；标签显示来源和更新时间。
- **验收**：
  - ✓ 导入后地址页 / 代币页显示对应信息（真实浏览器冒烟：token logo、公共标签、
    钓鱼警示、CSV 导出 / 导入；见实现记录）。
  - ✓ 未导入时界面与现在一致（`TokenLogo` 在 token-logos 未安装或状态查询失败时渲染 null；无钓鱼命中时不渲染任何风险文案）。
  - ✓ 来源和时间可见（Ops 卡片显示每个包的 source / license / datasets / itemCount / installedAt+updatedAt；地址标签行显示 `built-in` / `public pack` 与 `updated …`）。
- **实现记录（2026-12-24）**：
  - **目录与分发（决策 5，ADR-0010）**：`src/config/metadataPackCatalog.ts` 随包分发三个包清单（源、许可、备注、数据集 URL）：`token-logos`（Trust Wallet assets 10 条链的 `blockchains/<chain>/tokenlist.json`，MIT）、`public-labels`（`dawsbot/eth-labels` v1 `data/csv/accounts.csv`，144,378 行，MIT）、`phishing-addresses`（Forta labelled-datasets `labels/1/phishing_scams.csv`，6,726 行，MIT）。不含任何数据；无新环境变量。
  - **存储（迁移 0025）**：`metadata_packs`（id、installed_at、updated_at、item_count、source_url、license、details JSON）、`token_logo_index`（chain_id+address PK → logo_uri）、`phishing_addresses`（address PK、chain_id、tag、labels）；公共标签复用 `address_labels` 的 `source='pack'`。
  - **`MetadataPackService`**（`src/services/MetadataPackService.ts` + 纯解析 `metadataPackParsers.ts` + `src/util/csvParse.ts`）：`listPacks`（含已不在目录里的已安装孤儿包 `inCatalog:false`）、`installPack`（同包 single-flight；数据集有界并发 4 下载，单数据集 300s 超时（网络级失败 3 次重试）/ 25MB 上限 + content-length 预检 + 流式截断；全部下载解析成功后才在**一个事务**里替换该包行；公共标签先删 `source='pack'` 再 `onConflictDoNothing` 插入 → 内置/用户标签胜出；重装保留 installed_at；行插入按 500 行分块；accepted 以事务后实际入库计数）、`removePack`（事务删行 + token-logos 同时删缓存目录，带目录形状保护）、`lookupPhishing`、`resolveTokenLogo`（按 `<db 目录>/metadata/token-logo-cache/<chainId>/<address>.img` 文件缓存；未命中则按 https logoURI 拉取：10s 超时（网络级失败重试 1 次）、1MB 上限、PNG/JPEG/GIF/WebP 魔数嗅探、拒绝 SVG、原子写入 tmp+rename、同 key 合并 in-flight、失败负缓存 10 分钟最多 500 条；读取缓存文件也做魔数校验，损坏则重拉）。
  - **解析校验**：eth-labels 跳过截断/畸形地址（15 行）、空 nameTag（24,911 行）、按 (chainId, address) 去重（32,512 重复）；nameTag 截断到 64 字符，note 记 `eth-labels category: <label>`；TrustWallet tokenlist 兼容缺省 chainId 回退到数据集链、跳过零地址与非 https logoURI、按链+地址去重；Forta CSV 按地址去重、tag/labels 截断。
  - **API**：`GET /api/metadata-packs`；`POST /api/metadata-packs/:packId/install`（admin opt-in + 2/min·1；404 `pack_not_found`、502 `pack_download_failed` / `pack_parse_failed`）；`DELETE /api/metadata-packs/:packId`（admin opt-in + 4/min·2；404 `pack_not_found` / `pack_not_installed`）；`GET /api/chains/:chainId/tokens/:address/logo`（120/min·30；命中缓存或按需拉取；`Content-Type` + `nosniff` + `CSP default-src 'none'` + `max-age=3600`；无索引/无可用图片 → 404 `logo_not_found`）。OpenAPI 新增 `Metadata Packs` tag 与四条路径，标签与地址 schema 同步。
  - **标签 API**：`GET /chains/:chainId/labels/:address` 与 `GET /labels` 的 source 扩展为 `builtin | pack | user` 并返回 `updatedAt`；新增 `GET /api/labels/export`（admin opt-in + 10/min·3，CSV 附件 `chainId,address,label,note,source,updatedAt`，标准引号转义）与 `POST /api/labels/import`（admin opt-in + 3/min·2；原始 `text/csv` 请求体；2,000,000 字符 → 413、50,000 行 → 400 `too_many_rows`；表头需含 chainId+address；逐行校验、无效行计数 + 前 20 条 `{line, reason}`；有效行按 500 行分块在一个事务内 upsert 为 `source='user'`）。备份 JSON 只导出内置/用户标签，跳过 pack 行并在 notes 说明（避免恢复时把数万条 pack 行变成用户标签）。
  - **钓鱼警示**：`GET /api/chains/:chainId/addresses/:address` 在命中时附带 `phishing: {tag, labels, sourceChainId}`（AddressService 注入 `lookupPhishing`，查询失败只告警不伪造"安全"）；地址页命中时在 coverage 徽章下显示红色 `role=alert` 警示（`data-testid="phishing-warning"`，写明 Forta 数据集与来源链），未命中不渲染任何相关文案。
  - **UI**：Ops 页新增 `MetadataPacksCard`（位于 Artifact verification 与 Backup 之间）：每包名称/说明/source 链接/license 链接/数据集数量与链/备注/状态（installed · itemCount · updated 时间）/Install·Reinstall·Remove（403 / 429 / 不可达 / 其它错误分别文案；成功后 refetch；安装结果按数据集显示 accepted/skipped）；卡片内 **Labels CSV** 区：`Export labels CSV`（带 admin token 取文本后 Blob 下载为 `labels-YYYY-MM-DD.csv`）、`Import labels CSV…`（文件读取 → text/csv 上传 → `Imported N label(s) — M invalid row(s) skipped` + 前 3 条无效行原因）；packs 查询失败时卡片显示不可用 + Retry。`TokenLogo`（`src/components/ui/TokenLogo.tsx`）仅在 token-logos 已安装且查询正常时渲染 `<img>`（`getApiBase()/api/chains/:chainId/tokens/:address/logo`，装饰性 alt=""，懒加载，失败隐藏），接入地址页 holdings、Token 页标题旁（32px）与 Tokens 目录（20px）。地址标签行对 pack 行显示 `public pack` 徽章（`label-pack-mark`），对所有有 `updatedAt` 的标签显示 `updated <date>`（`label-updated`，title 为完整 ISO）。ENS 头像：`src/services/ens.ts` 新增 `fetchEnsAvatar`/`useEnsAvatar`（仅当 ENS 名称解析成功时调用 `getEnsAvatar`，使用已配置的 IPFS 网关），`EnsAvatar` 组件在地址页标题左侧（48px 圆形，失败隐藏）。
  - **集成期修复**：(1) **网络级重试**——undici 默认连接超时 10s，慢速网络访问 raw.githubusercontent.com 会以 "Connect Timeout Error" 失败；数据集下载对网络级失败最多重试 3 次（示例性退避 750ms/1500ms），token logo 拉取重试 1 次；HTTP 错误状态 / 解析错误 / 超过大小上限不重试（保持原测试语义）。数据集默认超时提高到 300s（12MB CSV 在慢速链路上需要 >180s）；前端 `packDownloadApi` 超时 600s。(2) **CSP 被根中间件覆盖**——`src/server.ts` 的 `secureHeaders(SECURE_HEADERS)` 默认在响应后覆盖所有安全头，把 logo 路由的 `Content-Security-Policy: default-src 'none'` 替换成了全局 `frame-ancestors 'none'`；改为 `overwrite: false`（保留路由自己设置的头），logo 路由的 CSP 设为 `default-src 'none'; frame-ancestors 'none'`，并补 `serverRootSurface` 测试。(3) **标签时间戳为空**——DuckDB 适配器 `rewriteInsertDefaultTokens` 会把 drizzle INSERT 里的 `default` 记号改写为 `NULL`，所以不显式写 `createdAt/updatedAt` 的行读回来都是 null；现在公共标签 pack 行、PUT 标签、CSV 导入行、内置种子行、`token_logo_index`/`phishing_addresses` 行都显式写入时间戳（如 `installTime` / `new Date()`），并补测试断言。(4) 备份 JSON 只导内置/用户标签（`collectBackupParts` 跳过 `source='pack'` 行并在 notes 说明，避免恢复时把数万条 pack 行变成用户标签）。
  - **偏差 / 没做到的**：`token-logos` 用 Trust Wallet 各链 `tokenlist.json`（体量小、可一次装完，但列表偏旧，ethereum 289 个 token、部分链仅数个）；未下载 700MB 的 TrustWallet assets 全仓或在安装时批量拉图，图片改为首次查看时按需拉取并文件缓存；`TokenLogo` 在未安装 pack 时不发起任何请求（避免 404 噪音）；ENS 头像只加在地址页标题（未改 EnsInline 表格行）；钓鱼警示只加在地址页（交易列表/合约页地址未加）；`token_logo_index` 不含未在 tokenlist 里的 token，因此 Anvil 本地部署的 token 不会显示 logo；CSV 导入不区分 `source` 列（一律作为用户标签）；同文件内重复 (chainId, address) 以首行为准（DuckDB `ON CONFLICT DO UPDATE` 实测行为）；本地浏览器 `/api/labels/export` 下载需在无 ADMIN_TOKEN 或已配置 admin token 时可用。
  - **测试**：新 `csvParse`（19）、`metadataPackParsers`（27）、`metadataPackService`（49，真实内存 DuckDB，覆盖安装/重装/移除/单飞/下载与解析失败/网络重试/大小截断/logo 拉取缓存与负缓存/魔数拒绝/钓鱼查询/行时间戳）、`metadataPackRoutes`（21，含 admin opt-in 与限流）、`metadataPacksService`（7）、`labelsService`（11）、`metadataPacksCard`（17）、`tokenLogo`（7）、`ensAvatar`（6）；更新 `labelsRoutes`（54，含 updatedAt/pack source/export/import）、`addressServiceSimple`（+3 phishing）、`addressPage`、`addressLabelEditor`、`opsView`、`tokenPage`、`tokensListPage`、`backupRestore`（含 pack 行排除）、`http`、`ens`、`seedBuiltinLabels`、`serverRootSurface`（路由 CSP 保留）；OpenAPI 路由覆盖测试通过。
  - **冒烟**：Anvil 1.7.1（`--chain-id 1` + chain 1 RPC 覆盖到本地节点；`anvil_setCode` 注入 Multicall3 与常量 WETH 合约）与一次性 DuckDB 开发栈（`/tmp/be-95/db.db`）：
    - 未安装时：Ops 卡片 3 个包均 "Not installed"（source/license 链接可见、无横向溢出）；Tokens 目录 / WETH token 页无 logo 元素（不发起 logo 请求）；钓鱼地址页无警示且无 "safe" 文案；未标注地址无 label。
    - `token-logos` 经 Ops 卡片 **真实网络下载**安装：464 items（10 个数据集，zksync 零地址 1 条跳过）10.6s；预置文件缓存后 `/api/chains/1/tokens/WETH/logo` 200 `image/png`（字节一致，`default-src 'none'; frame-ancestors 'none'` + `nosniff` + `max-age=3600`），未知 token 404 `logo_not_found`；WETH token 页 32px 圆标、Tokens 目录 12 个已索引 token 显示 20px 图标（未索引 token 404 后隐藏无破图），390px 无溢出。
    - `phishing-addresses` 经 Ops 卡片 **真实网络下载**安装：6,205 items（521 条重复地址跳过）34.8s；命中地址页红色警示 `Known phishing address — flagged by the Forta phishing dataset (Ethereum Mainnet): Fake_Phishing3901 (phish-hack). …`（`role=alert`），未命中地址无警示、全文无 safe/phishing 字样。
    - `public-labels`：本环境 GitHub raw 限速（12MB gzip 后 4MB 需 ~3.5 分钟且多次连接超时），Opus 内两次真实下载尝试分别触发 502 `pack_download_failed`（180s/300s 超时）——随后用同一 `MetadataPackService.installPack` 配合本地完整 CSV（144,378 行）注入一次性 DB，**真实解析 + 真实 DuckDB 事务写入 93,196 行耗时 9.7s**（跳过 51,182 行：畸形/空 nameTag/重复/被内置与用户标签覆盖），说明代码路径本身正确、下载耗时是该环境的网络限制。之后浏览器验证：预置用户标签（0x01d9…）保持 `user`，内置 USDT 保持 `builtin`（37 条内置与 pack 重叠均未被覆盖）；pack 地址页显示 `0x: Allowance Holder` + `public pack` 徽章 + `updated Dec 24, 2026, 20:33:19`（title 为 ISO）；用户标签与导入标签显示 updated 时间；Ops 卡片状态 `Installed · 93,196 items · updated …`。
    - Labels CSV：`GET /api/labels/export` 返回 93,266 行（header + 93,196 pack + 68 builtin + 1 user，RFC 4180 引号）；浏览器点击 Export 出现 "Labels CSV downloaded."；上传含 2 有效 + 2 无效行的 CSV → "Imported 2 label(s) — 2 invalid row(s) skipped" + `line 4: address must be…` / `line 5: label and note are both empty`，导入后 0x2222… 显示 `Imported Label` + updated 时间；note-only 行可读回。
    - 移除：Ops 卡片点击 Remove 分别移除 Phishing（警示随之消失、`/addresses` 不再含 `phishing` 键）、Token logos（缓存目录删除、logo 端点 404）、Public labels（pack 行 404；builtin 68 / user 3 保留）；全程无 console 错误、1280/390 无横向溢出。
    - 未在真实浏览器验证：ENS 头像（Anvil 无 ENS 名称解析，单测覆盖渲染/隐藏）；token logo 的远端 CDN 拉取（`assets-cdn.trustwallet.com` 在本环境不可达，单测用 mock 覆盖拉取/缓存/负缓存；浏览器验证的是文件缓存读取 + UI 渲染）；`public-labels` 的真实网络下载（见上，服务端网络受限，其余 2 个包是真实下载）。

## 10. P2

| 条目             | 现状                                                                            | 说明                                                                                                               | 前置     |
| ---------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------- |
| i18n             | 基础设施、诚实度与状态层、壳层 + Home/Blocks/Transactions/Search、Address、Contract、其余视图、动态时间/错误/标题与 Help 长文已落地（W0–W6，2026-12-24/25）：目录/运行时、`be:locale`、Settings 语言选择、haze-ui `LocaleProvider`、coverage 词汇与路由 detail 双语、状态页/错误态/Setup/ChainResetBanner、通用 toast、TopNavigation/CommandPalette/SearchBox/ChainSelector/ThemeToggle/ServiceSetup shell/RpcConfig、Home/Blocks/Transactions/交易详情卡片/Search 页、共享 UI 原语（`ui.*`）、地址页（概览/标签编辑器/覆盖度 detail/活动 tabs/筛选栏/TokenTransfers/InternalTxns/NftHoldings/BalanceHistory/Approvals/DeepScan/IndexSourceControl）、合约页（Info/Source/ABI/Events/Storage/Interact/Proxy/CompileVerify/Inferred ABI/Read-all/Diamond + storage/events 共享组件）、其余视图（Tokens/Token/NftGrid、Contracts 目录、Charts 含 chartStats 标签、Broadcast、Dev 控制台全套、Tools、SQL 控制台、Signatures、Ops + Metadata packs 卡 + Labels CSV、Coverage Legend、Help 索引/主题页壳）；全目录 2,799 key；zh-CN 目录改为按需加载 chunk（启动预载、切换失败回退 en 并提示）；动态时间/错误/`metaDescribe`/Help 长文与操作码描述已落地（W6） | 先做 zh-CN；方案见 [i18n-design-zh.md](./i18n-design-zh.md)，ADR [0011](./adr/0011-i18n-messages-zh-cn.md)（决策 6） | 已完成 |
| Blob 内容内置    | 交易页只有版本化哈希和 Blobscan 外链                                            | `eth_getBlobSidecars` 或信标层 `blob_sidecars` 取保留期内的 blob，Blobscan API v2 回退；超出保留期标 `unavailable` | —        |
| 离线签名库       | `SignatureService`：openchain 签名缓存，带负 TTL                                | openchain 导出端点、Sourcify 签名库 Parquet 一键导入 DuckDB；断网也能解方法名                                      | —        |
| Vyper 验证       | 本地编译只支持 solc                                                             | 先经 Sourcify 透传；本地 vyper 编译后置                                                                            | 8.1      |
| 人读交易摘要     | 无                                                                              | 只覆盖能由已解码数据生成的简单动作（转账、swap、approve）；生成不了就不显示                                        | 7.3      |
| Node 引擎下限    | `engines.node >= 26`，CI 只有 26；运行时依赖里最低的是 `evmole` 的 22           | 加 22 / 24 的 CI 矩阵找出真实阻塞项，确认可降再改 engines（阻塞项未知，属推断）                                    | 需要调查 |
| ERC-165 接口徽章 | 无                                                                              | 用 `supportsInterface` 批量探测（ERC-20 / 721 / 1155 / 1967 / 2981 等）                                            | 9.2      |

### i18n 方案（2026-12-24，先出方案）

设计文档：[`i18n-design-zh.md`](./i18n-design-zh.md)。要点：

- **架构**：自研类型化消息目录（`src/i18n`，`en` 为 source of truth、`zh-CN` 必须逐 key 补齐；`t(key, params)` + `useLocale` + `LocaleBoundary`，无依赖）；haze-ui 自带 `LocaleProvider`（`zhCN`/`enUS`）承载其组件内置文案（Dialog 确认/取消、Toast 关闭、Select/Pagination 占位等）。
- **默认英文 + 首访中文浏览器自动 zh-CN**：`be:locale` 持久化（进 `STORAGE_KEY_MANIFEST` 与备份）、`<html lang>`、`document.title`/`og:*` 同步。
- **测试改造**：默认 locale=`en` 且英文目录与今天逐字一致 → 643 处 `getByText` 等既有断言继续有效、基本不改；新增目录完整性/占位符测试、locale 解析测试、每波 zh-CN 抽查、`dataCoverageManifest` 双语与 `ogMeta` 双语。不删断言、不把文案断言换成 testid。
- **波次**：W0 基础设施 → W1 诚实度与状态层 → W2 壳层+Blocks+Transactions → W3 Address → W4 Contract → W5 其余视图 → W6 动态文案（时间/错误/标题）与 Help 长文。
- **不翻**：错误码/协议输出/第三方目录描述（metadata packs、RPC presets、builtin labels）/CSV 表头/静态 HTML 壳。
- **7 项决策**（2026-12-24 已按推荐默认确认，见设计文档 §11）：自研目录、en 默认 + 中文浏览器自动、Help 纳入 v1 单独一波、目录描述 v1 不翻、locale 进备份、静态壳保留英文、切换器放 Settings。

### i18n 实施记录

#### W0 基础设施（已完成，2026-12-24）

- **目录与运行时**（`src/i18n/`）：`catalog/types.ts`（`PlaceholderNames` / `ParamsFor` 模板字面量提取）、`catalog/en/{nav,settings}.ts` + `catalog/en/index.ts`（`enMessages`，key/参数类型的 source of truth）、`catalog/zh-CN/{nav,settings}.ts` + `catalog/zh-CN/index.ts`（`Record<MessageKey, string>`）、`locale.ts`（`t`/`translate`、`formatMessage`、`pluralKey`/`tPlural`、`resolveLocale`/`resolveInitialLocale`/`initLocale`/`getLocale`/`setLocale`/`syncLocaleFromStorage`/`readStoredLocale`/`subscribeLocale`）、`index.ts`（`useLocale` = `useSyncExternalStore`）。
- **接线**：`src/index.tsx` 顶层 `initLocale()`（首屏前设 `<html lang>`）、`Root` 调 `useLocale()` 并包 haze-ui `LocaleProvider locale={locale}`（haze-ui 对 `zh*` 自动选 `zhCN`）；`NavLinks` 全部用 `nav.*`（含 SQL/Ops admin aria-label）并自调 `useLocale()`；`RpcConfig` Settings 弹窗新增 Language 区（`select`，testid `settings-language-select`，`useLocale` 驱动即时刷新）。`DocumentTitle` 用 `useLocale` 并在 locale 变化时重跑（`deriveDocumentTitle/deriveMetaDescription` 接受保留参数 `_locale`，目录化标题在 W6）。
- **浏览器冒烟发现的订阅问题与修正**：`@native-router/react` 的 `<View />` 返回该次导航缓存的 route element（元素引用稳定），所以根组件重渲染时外层壳与 haze-ui Toast 会更新，但**路由页面自身不重渲染**（`Home` 里的 `NavLinks` 初次冒烟停留在英文，直到 reload 才变中文）。修正：`NavLinks` 自己调用 `useLocale()`；**约定**：渲染本地化文案、且不保证被已订阅父组件重渲染的组件调用 `useLocale()`（各路由页面在 W2–W5 外置时于组件顶部调用一次；`React.memo` 组件被本地化时同样）。ADR-0011 与设计文档 §4.2/§12 已记录。
- **持久化与备份**：`LOCALE_STORAGE_KEY = 'be:locale'` 入 `STORAGE_KEY_MANIFEST`（`includeInBackup: true`）；备份 v4 追加 `browser.locale`（未选过为 null；旧备份缺字段按 null 解析；非法值 malformed）；`executeRestore` 写完存储后 `syncLocaleFromStorage()` 立即生效。
- **决策 2 实现**：存储的有效显式值优先；否则 `navigator.languages[0]` 是 `zh`/`zh-*`/`zh_*` → `zh-CN`，否则 `en`；自动探测不写存储。
- **测试**：新 `i18nCatalog.test.ts`（9：双语 key 平齐/非空去空白/占位符一致/复数成对、`formatMessage`、`pluralKey`）、`i18nLocale.test.tsx`（15：`resolveLocale` 各分支、`setLocale` 持久化+`<html lang>`+单次通知、`syncLocaleFromStorage`、存储写失败内存兜底、`initLocale` 自动探测不落盘、`useLocale` harness 实时切换、无 Provider 直接渲染 `t()`、zh 壳层 key）、`i18nSettings.test.tsx`（3）、`i18nNav.test.tsx`（1）；`tests/setup.ts` 每用例清 `be:locale` + `syncLocaleFromStorage()` 复位 en，haze-ui mock 补 `LocaleProvider` 透传；`localBackup.test.ts`（locale 计划写入/跳过、非法值拒绝、缺字段兼容）、`backupRestore.test.ts`（显式 choice 导出/null、恢复即时生效）、`storageKeys.test.ts`（`be:locale` 字面量、导出 totality fixture）、`rpcConfigBackup.test.tsx` 夹具补 `locale: null`。
- **文档**：ADR [`0011`](./adr/0011-i18n-messages-zh-cn.md)（+索引）；设计文档状态/决策/§12 偏差记录；`docs/CONFIG.md` 浏览器偏好节；CHANGELOG。
- **偏差**：无独立 `LocaleBoundary`（根组件 `useLocale()` 订阅 + 页面/组件自订阅约定，见上）；W0 顺带外置 `nav.*` 与 Settings 语言区；`tPlural` 无复数 key 测试待 W2/W6；目录体积 W0 实测 ~3 KB（两条目录源码，未到动态加载阈值）。
- **验证**：见交付说明（`pnpm typecheck`、`pnpm lint`、定向测试、`vitest --changed`、全量、`pnpm build`、真实浏览器冒烟）。浏览器冒烟（Anvil 1.7.1 + 一次性 DuckDB 开发栈）：默认 en（`<html lang="en">`、`be:locale` 为空、nav 英文）；Settings 切到 简体中文 后 **即时** nav 变 区块/交易/…、SQL/Ops aria-label 中文、heading 语言 / label 显示语言、`<html lang="zh-CN">`、`be:locale=zh-CN`；真实 haze-ui toast 关闭按钮 aria-label 由 `Close` 变 `关闭`；刷新后保持 zh-CN；切回 English 即时还原；新文档中 `navigator.languages=['zh-CN','en']` 且无存储时自动 zh-CN 且不落盘；390px 无横向溢出；全程无 console 错误。`document.title` 仍为英文（W6 目录化）。

#### W1 诚实度与状态层（已完成，2026-12-24）

- **目录**：新增 `common`、`coverage`、`errors`、`notFound`、`routerError`、`backendOffline`、`setup`、`chainReset`、`toast` 九个域（en / zh-CN 同构），`en/index.ts` 与 `zh-CN/index.ts` 合并；`locale.ts` 新增 `getMessageTemplate(key)`，新 `src/i18n/rich.tsx` 的 `richMessage(key, nodes)` 支持占位符替换为 React 节点（内联 `<code>`，保持目标语言词序）。
- **coverage 词汇与 dataCoverage**：`CoverageBadge` 的 `COVERAGE_WORDS` 换成 `coverageWord(level)`（`coverage.word.*`），label 走 `coverage.label`；`dataCoverage.ts` 的 `detail` 改为 `detailKey`（`coverage.route.*` 类型化 key），19 条路由 detail 双语（中文遵守诚实度措辞：partial/抽样/未完成/不宣称完整）；`dataCoverageProps()` 经 `t()` 输出；`Coverage/Legend` 等级词随语言切换。
- **状态层**：`NotFound`、`RouterError`（not-a-contract 与通用卡片）、`LoadingState`、`ErrorState`/`EmptyState`/`BackendOfflineState`、`SetupRequiredScreen`、`ErrorBoundary`（函数式 fallback 订阅 locale）、`ChainResetBanner`（`tPlural` 计数单位 + 成功 toast + `toastJoin` 句间拼接 + 403 指引 `errors.adminTokenRequired`）；均自调 `useLocale()`。`SetupRequiredScreen` 的 HTTPS 提示用 `richMessage` 保留 `<code>` 片段。
- **通用 toast/复制反馈**：`util/clipboard.ts`（`toast.copy*`）、`util/pwa.ts`（`toast.update*`/`toast.reload`）、`CopyButton` 与 `useCopyLabel`（`common.copy*`）。
- **测试**：`dataCoverageManifest.test.ts` 改为双语 detail 非空 + `detailKey` 前缀；新 `i18nW1.test.tsx`（7：coverage 词/徽章实时切换、NotFound、Loading/Error/Empty/BackendOffline、ErrorBoundary、Setup HTTPS/复制、ChainResetBanner 中文 note/toast、useCopyLabel）、`i18nW1RouterError.test.tsx`（2）；`clipboard.test.ts` +2（zh 默认成功/失败文案）、`pwa.test.ts` +1（zh 更新提示）。英文断言零删除。
- **偏差**：`Coverage/Legend` 的定义/示例正文与 `ServiceSetup` 的 DiscoveryGate/ScanningScreen/DegradedModeBanner/SwitchedBackendBanner/ConnectionStatus 留待 W2/W5；`adminGate` 常量与其他 403 调用点留待 W6；英文 coverage 词保持迁移前原文（`cached` 等），中文按 §8.1 的 `已缓存（不可变）`；`ErrorState`/`EmptyState` 默认值与 CopyButton 顺带外置。
- **验证**：见交付说明（`pnpm typecheck`、`pnpm lint`、定向测试、`vitest --changed`、`pnpm build`、真实浏览器冒烟）。

#### W2 壳层 + Blocks + Transactions（已完成，2026-12-24）

- **目录**：新增 `shell`（52）、`home`（125）、`blocks`（90）、`transactions`（87）、`txCards`（168）、`rpcConfig`（91）、`palette`（27）、`search`（57）、`ui`（46），`common` 增 `chainPageInfo`；全目录 860 key。实测 JSON en 58.6 KB / zh 41.2 KB，gzip en 17.4 KB / zh 19.4 KB / 合并 36.9 KB（继续静态 import）。
- **壳层**：`TopNavigation`（palette 触发器）、`ChainSelector` + `AddCustomChainForm`、`ThemeToggle`（zh mode 名也译为浅色/深色/跟随系统）、`BackendVersionChip`、`CommandPalette`（actions/filter 随 locale 重算）、`SearchBox`、`ServiceSetup` 其余壳层（ConnectionStatus/DegradedModeBanner/SwitchedBackendBanner/ScanningScreen）、`RpcConfig` 全量（保留 W0 的 `settings.language.*`）。
- **Home + Blocks + Transactions + Search**：`Home`（hero/stats/Gas 面板/Watchlist/GettingStarted/UnsupportedChainState）、`Blocks`（列表/详情/内部交易 + `internalTxnsShared`，`TRUNCATED_LIST_NOTE` 常量改自订阅 `TruncatedListNote` 组件并做 Address 1 行切换）、`Transactions`（List/Pending/Detail/CallTrace/methodColumn/RawDataBlock）、`Transactions/detail/*` 13 张卡片、`/search` 页 + `degradedReasons`。
- **共享 UI 原语**：`DataTable`/`Pagination`、`RefreshButton`、`TxStatusBadge`、`NewBlocksNotice`、`AddressQr`、`RawJson`、`UnitToggle`、`SegmentedProgressBar`、`TokenOverviewFacts`、`NftThumb`、`TracedProgress` 统一用 `ui.*`，供后续视图复用。
- **提前落地的动态文案**：`gasWindowLabel()`（`services/gasHistory.ts`）改为调用期 `t()`（`home.gas.window.*` / `home.gas.windowNoBlocks`），en 输出逐字不变。
- **浏览器冒烟抓到的布局修复**：中文「搜索」按钮因无断行点被 flex 压成两行（英文 Search 无此问题）→ `topNavigation/styles/search.ts` 加 `flex-shrink: 0; white-space: nowrap`。
- **测试**：新 8 个文件 `tests/unit/i18nW2{Shell,Home,Blocks,TxCards,TxCore,RpcConfig,SearchPalette,Ui}.test.tsx`（48 用例）；既有 66 文件 762 用例零改动全绿；全量 `vitest --maxWorkers=4` 与 `pnpm build` 通过；真实浏览器（Anvil 1.7.1 + 一次性 DuckDB）验证中文页面、即时切换、命令面板/链选择器/Settings、390px 7 页面无溢出、无 console 错误。
- **留待后续**：`Address` 自有文案（W3）、`Contract`（W4）、其余视图与 `Coverage/Legend` 正文（W5）；动态时间/错误/标题、`evmDisassemble` 描述、`UsdValue` title（W6）；`views/index.tsx` 的 `ContractSkeleton` 随 W4。

#### W3 Address（已完成，2026-12-25）

- **目录**：新增 `address`（200）、`addressActivity`（178）、`addressScan`（57）；全目录 1,295 key；JSON en 94.2 KB / zh 93.1 KB，gzip en 25.5 / zh 28.3 / 合并 53.8 KB（继续静态 import）。
- **范围**：地址页 19 个源文件全部外置——`index.tsx`、`coverage.ts`、`summaryStats.ts`、`sectionAnchors.ts`、`addressView/*`、`CrossChainStrip`、`KnownTokens`、`TxFilterBar`、`TokenTransfers`、`InternalTxns`、`NftHoldings`、`BalanceHistory`、`approvals`、`DeepScan`、`IndexSourceControl`；顶层页面/面板自调 `useLocale()`；模块级标签表改调用期 `t()`。
- **整合修正**：目录禁止前后空白 → 删除重复 `address.tokenOverview.rawUnitsNote` 改用 `ui.token.rawUnitsNote`（JSX 保留原空格）；InternalTxns scope note 合并为 `scopeNote` / `scopeNoteWithDeeper` 整句；zh 用词对齐（发送方/接收方、外部区块浏览器、浏览器后端本地数据库等）。
- **测试**：新 `i18nW3Address`（6）+ `i18nW3Activity`（7）+ `i18nW3Scan`（16）= 29 用例；既有 19 文件 358 用例零改动绿；全量 `vitest --maxWorkers=4` 454 文件 6,163 通过 / 2 跳过；`pnpm typecheck`、`pnpm lint`（0 errors）、`pnpm build` 通过；真实浏览器（Anvil + 一次性 DuckDB，ERC-20/ERC-721 + Multicall3）验证即时切换、标签/审批/余额/NFT/筛选校验/内部交易/索引源/深度扫描完成态、390px 无溢出。
- **既有缺陷（冒烟暴露，未修）**：深度扫描完成后后端 `reason: 'deep-scan'` 不被前端 `txUnavailabilityReasonSchema` 接受（地址交易/内部交易报 payload 错、覆盖度变不可用）；`POST .../scan` 的 pending 响应 `cursorBlock: -1` 被 `parseScanJob` 拒（界面报 `Malformed scan job response`，任务仍在跑）。两者在 HEAD 即存在（commit 137e80d）。
- **留待后续**：`Contract`（W4）；Tokens/Token/Charts/Broadcast/Dev/Tools/Sql/Signatures/Ops/Coverage Legend/Help 索引（W5）；时间/错误/`metaDescribe`/Help 长文（W6）。

#### W4 Contract（已完成，2026-12-25）

- **目录**：新增 `contract`（176）、`contractInteract`（144）、`contractVerify`（85）、`contractEvents`（181）、`contractStorage`（68）；全目录 1,949 key；JSON en 141.3 KB / zh 139.8 KB，gzip en 37.1 / zh 40.6 / 合并 77.7 KB（仍低于 80 KB 阈值，继续静态 import；已逼近上限，W5/W6 后须复测，超出即按设计 §4.1 动态加载 zh-CN）。
- **范围**：`Contract/*` 全部自有文案（Info/Source/ABI/Events/Storage/Interact/Proxy/CompileVerify/Artifact/Inferred ABI/Read-all/Diamond）+ `components/storage/**` + `components/events/**` + `RpcFunctionError` + `wrongRouteCopy`（改调用期 `noOnChainCodeCaveat()`，Token 1 行切换）+ `views/index.tsx` 的 `ContractSkeleton` + `util/storageSlots` 的键校验错误。
- **调用期解析**：`resolveProxyImplementation` 代理标签改 key 表 + 调用期函数；`eventTable/sort.ts` 的 `defaultSortOptions` 改为函数；`AbiListPanel` 的 `categoryLabel` 改调用期；`EventRow`（memo）自订阅；`ContractInteract` 区块错误状态改布尔（随语言重译）、撤销摘要 render 期解析；`CompileVerifyPanel`/`SourcifyVerifyPanel`/`ManualVerifyPanel` 的 `describeSubmitError` fallback 走 `t()`；`stateOverrideInput` 错误/警告 key 化。
- **测试**：新 `i18nW4CoreVerify`（4）+ `i18nW4EventsStorage`（8）+ `i18nW4Interact`（7）= 19 用例（含 live 切换）；既有相关测试零改动绿；全量 `vitest --maxWorkers=4` 457 文件 6,182 通过 / 2 跳过；`pnpm typecheck`、`pnpm lint`（0 errors / 95 warnings）、`pnpm build` 通过；真实浏览器（Anvil + 一次性 DuckDB，已验证 Vault / 未验证盒合约 / 代理地址 / EOA）验证 Vault 全 tabs、事件范围/统计/筛选/raw log、存储实时值/提示、交互 read-all/校验/写表单、推断 ABI 横幅/风险扫描/Custom ABI/验证面板、代理检测卡、即时 en↔zh 切换与 390px 无溢出。
- **既有缺陷（冒烟暴露，未修）**：`IndexingRangeManager` 方向徽章 SVG path 非法（`M5 12l12M19 12`，Events 标签页 console 报错），HEAD 即存在。
- **留待后续**：Tokens/Token/Charts/Broadcast/Dev/Tools/Sql/Signatures/Ops/Coverage Legend/Help 索引（W5）；`describeCallError`/cast/viem reason、`parseStateOverride` details、`abiRiskScan` 文案、时间/错误/`metaDescribe`/Help 长文（W6）。

#### W5 其余视图（已完成，2026-12-25）

- **目录**：新增 `tokens`（80）、`contractsList`（16，补 `/contracts` 目录页）、`charts`（46）、`broadcast`（57）、`dev`（172）、`tools`（40）、`sql`（26）、`signatures`（23）、`ops`（191，含 Metadata packs 卡与 Labels CSV）、`adminConsole`（2，共享限流提示）、`help`（20，索引/主题页壳）；`coverage` +21 图例键、`common.unknownError`、`settings.language.loadFailed`。全目录 **2,645 key**（W5 新增 696）。
- **zh-CN 动态加载**：目录 gzip en 51.4 / zh 56.3 / 合并 107.7 KB 超 §4.1 阈值 → `locale.ts` 将 zh-CN 改为动态 `import()` chunk（构建产物 `zh-CN-*.js` 195 KB / gzip 58.1 KB）；`preloadLocale`（启动前等待）、`requestLocale`（Settings 切换，失败 toast 保持原语言）、`setLocale` 保持 `void` 同步签名；`index.tsx` 预载失败回退 en + toast；`tests/setup.ts` 预载 zh-CN，新增 `i18nLocaleLazy.test.ts`（2）。
- **范围与改造**：Tokens/Token/NftGrid；Contracts 列表；Charts + `services/chartStats.ts` 标签；Broadcast（richMessage 警示 + tPlural 计数）；Dev 控制台全部文件（`devForm` 校验、`NodeCard`/`DevConsole`/各卡片）；Tools `buildToolCards` 调用期解析；SQL gate/results/editor；Signatures 分类器与 LookupSection；Ops 全部卡片 + uninstall + metadata packs/labels CSV（`formatStatusCounts` 状态映射、`uninstallErrorText`、rescan 子句 tPlural、richMessage 代码/加粗片段）；Coverage Legend key 表；Help 索引/主题页壳。
- **留待 W6**：`helpContent.ts` 全文（topic 标题/摘要/正文、快捷键、术语、FAQ、`HELP_INDEX_TITLE` 等；当前 zh 的 Help 索引页壳中文、内容数组仍英文）、`metaDescribe`、`formatDayTick`/`formatDateTime`/`formatRelativeTime`、`UsdValue` title、`describeCallError`/cast/viem reason、`parseStateOverride` details、`abiRiskScan` 文案；en 单目录 gzip 51.4 KB 略超 50 KB 阈值，W6 后统一评估是否进一步拆分 en 域目录。
- **测试**：新 `i18nW5Static`（5）+ `i18nW5MetadataPacks`（1）+ `i18nLocaleLazy`（2）；全量 `vitest --maxWorkers=4` 460 文件 6,191 通过 / 2 跳过；`pnpm typecheck`、`pnpm lint`（0 errors / 95 warnings）、`pnpm build` 通过；真实浏览器（Anvil 1.7.1 + 一次性 DuckDB，`ADMIN_TOKEN=` 空）验证首次 en→zh 切换加载 chunk、13 个 W5 页面中文正文/即时切换/持久化、390px 无横向溢出（SQL 锁定探测的 403 为预期网络日志）。

#### W6 动态文案与长文（已完成，2026-12-25）

- **目录**：新增 `time`（16）、`meta`（34）、`abiRisk`（12）、`backup`（33）；`errors` +18（API/网络/回滚/钱包/panic/403 短指引）、`contractInteract` +36（参数解析/编码、stateOverride 细节、read-all 原因），以及 `home.watch.activityTitle`、`blocks.internalTxns.blockTxListUnusable`、`transactions.trace.abi.*`、`txCards.opcode.frame.undefinedOpcode`。全目录 **2,799 key**（W6 新增 154）；目录 JSON gzip en 54.2 / zh 59.4 / 合并 113.6 KB（zh-CN 仍按需加载，en 初始包 54.2 KB）。
- **动态时间**：`formatDuration`/`formatRelativeTime`/`formatDateTime`、`formatDayTick`、`formatEtaDuration`（en 输出不变，zh 输出中文单位/中文日期）、`UsdValue` 价格时间 title（ZH 即时切换）、watch 浏览器通知标题/正文。
- **动态错误**：`formatContractCallError`、`describeCallError`/`describeRevertedCall`、`paramParsing` 全部参数校验（标签/必填/list/tuple/scalar）、cast/viem/guessed reason、`parseStateOverride` details、`readAllGetters` 失败原因、`describeApiError` 403 短指引（Watchlist 改整句）、`abiRiskScan` flag 文案（渲染期重算）、`wallet` 错误、`txDecode` Panic 描述（`RevertReasonCard` 改存 rawData、渲染期格式化）
- **标题与 meta**：`metaDescribe` 改用 `meta.*` + `translateIn(locale, …)`（链名/哈希前缀/产品名保留；服务端 `og-meta.ts` 按决策 6 仍输出英文静态壳），`DocumentTitle` 在 locale 切换时重算 `document.title`/`og:title`/`og:description`，`/help*` 标题/摘要取本地化 Help 内容。
- **Help 长文**：`views/Help/helpContent.ts` 保持英文原常量/数组导出；`src/i18n/help/`（types/store + `zh-CN/{index,topicsA,topicsB,reference}.ts`）提供 8 个 topic 全文、快捷键、术语表、FAQ 与索引常量的中文；随 zh-CN chunk 懒加载（加载失败/未载入回退英文）；Help 索引/主题页改用 `getHelpContent(locale)`/`findHelpTopic(slug, locale)`。`src/i18n/opcodes/` 提供操作码中文描述（固定表 + PUSH/DUP/SWAP/LOG 参数化），`OpcodeFrameInspector` 展示中文 tooltip。
- **测试**：新 `i18nW6Dynamic`（6）+ `i18nW6Help`（4）+ `i18nCatalog` 增 Help 双语检查（+1）；`i18nW3Scan` zh ETA 断言由 `~9s` 改为 `~9 秒`（预期行为变化），其余英文断言零改。全量 `vitest --maxWorkers=4` **462 文件 / 6,202 通过 / 2 跳过**；`pnpm typecheck`、`pnpm lint`（0 errors / 95 warnings）、`pnpm build` 通过；真实浏览器（Anvil 1.7.1 + 一次性 DuckDB 开发栈）验证默认 en `/help` → Settings 切 zh-CN 触发 zh catalog/help/opcodes 加载并即时重译、Help 索引/主题页中文与 `document.title`/`og:*` 中文、深链刷新保持、`/help/contracts` 中英互切、390px Help 页无横向溢出、zh 下区块列表 `3 分钟前` 相对时间与交易页中文标题/日期，全程无 console/page 错误。
- **已知/留待**：后端 SearchService 建议行（`Latest block number:`/`Recent transactions:` 等）仍按服务端数据原样显示；`formatUsd` 的 `$` 与 `formatFileSize` SI 单位保持原格式；en 单目录 gzip 54.2 KB 仍略超 50 KB 阈值（Help 长文只在 zh chunk）。

## 11. 不做

- **全量索引**：归档节点加 TB 级数据库，违背 ADR-0003。
- **托管账号 / API Key 体系**：PM 已划为范围外（ADR-0003）。
- **DEX 成交、跨链资金图谱**：依赖托管数据集。
- **完整源码级步进调试器**：Tenderly 级别，投入远超 RPC 能提供的数据。

## 12. 排期与依赖

| 波次 | 条目            | 理由                                                               |
| ---- | --------------- | ------------------------------------------------------------------ |
| W1   | 7.1 → 7.2       | 新能力里证据最硬、同类普遍具备；7.2 和 9.4 依赖它                  |
| W2   | 7.3             | 给 7.1 的"变了什么"补上"为什么变"；MCP 的 `trace_transaction` 靠它 |
| W3   | 8.1 → 8.2       | 先打通 forge / hardhat 的官方验证入口（小而确定），再做零粘贴识别  |
| W4   | 8.3             | 本地开发闭环的最后一块                                             |
| W5   | 7.4（拆 a / b） | 最重，公共 RPC 受限最多，放在本地闭环之后                          |
| 之后 | 9.1–9.5、§10    | 按容量                                                             |

```mermaid
flowchart LR
    a[7.1 State Diff] --> b[7.2 余额变化表]
    a --> m[9.4 MCP]
    c[7.3 帧级解码] --> m
    d[7.4 操作码追踪] --> m
    e[8.1 Etherscan 端点] --> f[8.2 产物自动验证]
    c --> s[P2 人读摘要]
    g[9.2 读全部] --> h[P2 ERC-165]
```

## 13. 决策记录

2026-12-23 由维护者确定。条目正文里的"决策 N"指下表。决策 4、5 是长期约定，实现对应条目时按
`docs/adr/README.md` 的流程各记一条 ADR。

| 编号 | 决策                                           | 影响条目 | 落地时要做的事                                                                                                                   |
| ---- | ---------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 新增 `verificationSource: 'artifact'`          | 8.2      | 扩展 `VerificationSource` 联合类型和来源 chip；声明取代顺序（建议与 `local-compile` 同级）                                       |
| 2    | 外部索引历史不落库                             | 9.1      | 不建历史表、不为历史做迁移（源配置表 `address_index_sources` 属于 (a) 的每链配置）；本波只做 (a)(b)(c)，翻页如做则实时请求外部源 |
| 3    | Etherscan 端点的 `apikey` 映射到 `ADMIN_TOKEN` | 8.1      | 未配置时放行，与现有 opt-in 写端点一致；文档写明 forge / hardhat 的配置方法                                                      |
| 4    | MCP 永久只读                                   | 9.4      | 写入类和节点控制永不进 MCP；`docs/MCP.md` 把只读写成长期规则                                                                     |
| 5    | 只分发目录和清单，不分发数据                   | 9.1、9.5 | 公共源目录和数据包清单随包；下载由用户触发                                                                                       |
| 6    | i18n 先做中文，先出方案                        | §10      | 先出文案外置与测试改造的设计，范围 zh-CN                                                                                         |
| 7    | 7.4 第一版接受没有源码映射                     | 7.4      | 第一版只到 pc + 操作码；sourceMap 由 7.4c（2026-12-25）作为后续项补齐                                                            |

## 14. 核实方法与局限

- **同类项目**：四份只读网络调研，带来源 URL；约 15 条关键事实另行检索交叉确认。其中一处把 Otterscan 的发布年份写成 2026，已按 GitHub
  tags 页更正为 2025。
- **生态数据源**（签名库、标签集、Routescan 限额）：专项调研没有完成，这部分来自检索摘要，未经全文核对。
- **Blockscout 文档**：官方站点直连超时，调研读的是 GitHub 上的文档源。
- **本项目**：只读代码与 grep，表中"现状"逐项对过符号和文件；标 ? 的格没有核实。
- **刷新方法**：重读各项目的 releases 页和 §15 的来源，按 §3 的矩阵逐行更新，并改本文顶部的快照日期。已开工的条目不要因为竞品变化而重排，除非对应证据被证伪。

## 15. 来源

- Blockscout 许可：<https://docs.blockscout.com/devs/blockscout-license>
- Blockscout 节点要求：<https://docs.blockscout.com/setup/requirements/client-settings>
- Blockscout 微服务：<https://docs.blockscout.com/setup/microservices>
- Blockscout 本地链 compose：<https://docs.blockscout.com/setup/deployment/docker-compose-deployment>
- Blockscout
  Foundry 验证：<https://docs.blockscout.com/devs/verification/foundry-verification>
- Blockscout
  eth-bytecode-db：<https://docs.blockscout.com/devs/verification/ethereum-bytecode-database-microservice>
- Blockscout 代理冲突 PR：<https://github.com/blockscout/blockscout/pull/12846>
- Blockscout MCP：<https://github.com/blockscout/mcp-server>
- Otterscan `ots` API：<https://docs.otterscan.io/api-docs/ots-api>
- Otterscan 发布：<https://github.com/otterscan/otterscan/tags>
- Reth 的 `ots` 命名空间：<https://reth.rs/jsonrpc/ots/>
- Ethernal：<https://github.com/tryethernal/ethernal>、<https://doc.tryethernal.com/getting-started/cli.md>
- Rivet：<https://github.com/paradigmxyz/rivet>
- Xylem：<https://github.com/arifintahu/xylem>
- Anvil DevNet：<https://github.com/martianacademy/anvil-devnet-ui>
- Geth 内置 tracer：<https://geth.ethereum.org/docs/developers/evm-tracing/built-in-tracers>
- Anvil RPC：<https://www.getfoundry.sh/anvil/rpc-methods>
- Foundry 验证器选项：<https://www.getfoundry.sh/reference/common/verifier-options>
- Tenderly 检查交易：<https://docs.tenderly.co/developer-explorer/inspect-transaction/overview>
- Phalcon：<https://docs.blocksec.com/phalcon/phalcon-explorer/quick-start>
- Etherscan MCP：<https://docs.etherscan.io/build-with-ai/mcp>
- Etherscan 识别的代理类型：<https://info.etherscan.com/types-of-proxy-contracts-detected-by-etherscan/>
- Sourcify API：<https://docs.sourcify.dev/docs/api/>
- Sourcify 签名库：<https://docs.sourcify.dev/docs/repository/signature-database/>
- Routescan 限额：<https://docs.routescan.io/plans-and-limits/rate-limits>
- eth-labels：<https://github.com/dawsbot/eth-labels>
- Forta 标签集：<https://github.com/forta-network/labelled-datasets>
- TrustWallet assets：<https://github.com/trustwallet/assets>
- Blobscan API：<https://docs.blobscan.com/docs/api>
