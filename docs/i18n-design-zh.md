# i18n 方案（zh-CN）

> **状态**：设计文档（2026-12-24），决策 1–7 已按推荐默认确认（见 §11）。实现按 §7 波次推进：**W0–W6 已完成**（2026-12-24/25，偏差记于 §12），ADR 为
> [ADR-0011](./adr/0011-i18n-messages-zh-cn.md)。

## 1. 现状（事实）

- **零 i18n 基础设施**：`i18n`、`react-intl`、`lingui`、`locale`（除排序用
  `localeCompare`）在 `src` 中无命中；`index.html` 固定 `lang="en"`。
- **前端规模**：`src/views` + `src/components` 共 238 个 `.ts`/`.tsx`（159 个
  `.tsx`，约 4.1 万行）；启发式统计 151 个文件含界面文案，约 1,500–2,000 条散文/标签字符串（引号内多词字符串 1,399 条 +
  JSX 文本节点）。
- **文案分布**（不只是 JSX 文本）：
  1. JSX 文本、属性（`aria-label`、`title`、`placeholder`、`label=`、`message=`）与
     `toast.*` 调用；
  2. `src/util/format.ts`：`min ago` / `hours ago` / `days ago` /
     `${days}d ${hours}h`；
  3. `src/views/dataCoverage.ts`：每个路由的诚实度 `detail`（被
     `tests/unit/dataCoverageManifest.test.ts` 钉死——改文案是刻意行为）；
  4. `CoverageBadge` / `PageCoverageBadge`：coverage 等级词汇与徽章；
  5. `src/util/metaDescribe.ts`（145 行）：`document.title` 与 `og:title` /
     `og:description`（被 `tests/unit/ogMeta.test.tsx` 钉死）；
  6. `src/views/Help/helpContent.ts`（346 行）：帮助长文（`HELP_INDEX_TITLE`
     等常量 + 话题正文）；
  7. 配置/目录数据：`src/config/metadataPackCatalog.ts`（包描述/备注）、`src/config/rpcPresets.ts`（`description`）、`src/config/builtinLabels.ts`（标签文本，属数据）；
  8. 错误文案：`formatContractCallError` 等格式化函数与各视图的错误映射；
  9. 状态页：`NotFound`、`RouterError`、`LoadingState`、`BackendOfflineState`、`SetupRequiredScreen`、`ErrorBoundary`；
  10. 服务端注入的静态壳：`index.html`（`<title>`）与
      `src/middleware/og-meta.ts` 注入的 `og:*`；`manifest.webmanifest`
      名称。后端 JSON 只返回错误码（`label_not_found` 等），不返回界面句子。
- **测试钉子**：`tests/unit/pages` 75 个页面测试文件；pages/components 测试里
  `getByText(` 643 处，另有大量 `toContain('…')` / `toBe('…')`
  文案断言；`data-testid` 397 处（新组件普遍有）。`tests/setup.ts` 全局
  `vi.mock('haze-ui')`（现有 mock 列表不含 `LocaleProvider`）。
- **已有可复用范式**：
  - 偏好持久化：`src/themePreference.ts`（读/写 + 设置 DOM 属性）+
    `src/util/storageAccess.ts`（localStorage 不可用时降级）+
    `src/util/storageKeys.ts` 的 `STORAGE_KEY_MANIFEST`（每个 key 必须登记
    `id/owner/includeInBackup`，测试检查）；
  - 根节点：`src/index.tsx` 的 `Root` 在
    `div.cx(lightTheme, spacing, typography, motion)` 内挂
    `ToastContainer → DiscoveryGate → ErrorBoundary → App`，`DocumentTitle` 在
    `App` 内监听路由并写 `document.title`/`og:*`。
- **此前未注意到的现成资产**：**haze-ui 1.30 自带 `LocaleProvider` /
  `useStrings` / `zhCN` / `enUS` /
  `createStrings`**（`node_modules/haze-ui/dist/components/LocaleProvider/`，主 barrel 导出）。其内置文案（`confirmDialog`
  的 Confirm/Cancel、`toast` 的 Close、`select` 的 placeholder、`pagination`
  的 Previous/Next、`empty` 的 No data 等）都在 `locale.js`
  的字符串表里，`zh-cn.js` 已有完整中文。`useStrings` 对 `locale` 以 `zh`/`zh-`
  开头时自动选
  `zhCN`。**haze-ui 组件自身的英文内置文案也属于要中文化的范围**——直接复用其 Provider，不需要自造。

## 2. 目标与非目标（v1 = zh-CN）

**目标**

- 运行时在 English（默认）与 简体中文（`zh-CN`）之间切换：即时生效、刷新/深链保持、无 Provider 也能渲染（保护现有测试，见 §5）。
- 同步 `<html lang>`、`document.title` 与
  `og:*`；haze-ui 组件内置文案随 locale 切换。
- 范围：全部界面文案（壳层、各路由、状态页/错误态）、coverage/诚实度词汇与
  `dataCoverage` detail、动态时间与错误文案、`metaDescribe`
  标题、Help 长文（独立波次，见 §7）。
- 英文目录是「迁移前逐字原文」，现有英文断言保持有效（见 §5）。

**非目标（明确不做/不翻）**

- 其他语言、RTL 布局；URL locale 前缀 / 多语言路由 /
  SSR 多语言（本工具是单用户本地 SPA）。
- 后端 locale 协商与后端 JSON 错误句子的翻译：只翻错误码在前端的展示映射，`code`
  值不动。
- 第三方数据与目录内容：`metadataPackCatalog` 的包描述/备注、`rpcPresets` 的
  `description`、`builtinLabels` 的标签（v1 保持英文，结构上未来可迁移）。
- 面向机器/协议/开发者的输出：Etherscan 兼容端点响应、`cast`/viem 脚本、CSV 导出表头与文件名、SQL 结果、MCP 工具描述与输出、`manifest.webmanifest`
  名称、`index.html` 与 `og-meta.ts` 的静态壳（保留英文；浏览器内动态
  `document.title`/`og:*` 仍随 locale 更新）。
- 不翻译：产品名
  `My Block Explorer`、链名、代币符号、地址/哈希、函数名/选择器、`data-testid`、CSS 类名、路由路径、storage
  key、错误码、`gas`/`gwei`/`wei`/`ETH`、`RPC`/`ABI`/`ENS`/`NFT`/`ERC-20`/`EIP`
  等通用缩写。

## 3. 架构选型

### 3.1 方案对比

| 方案                       | 依赖/构建                                        | 类型安全                                                                         | 测试接入                                                   | 适配度                                                            |
| -------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- |
| **自研类型化目录（推荐）** | 0 依赖，无需构建插件                             | 最强：`en` 目录推导 key 联合类型，`zh-CN` 必须逐 key 补齐（编译期 + 测试双保险） | 模块级 locale，`t()` 无需 Provider；现有测试零改动         | 契合 ADR-0003 轻量定位与既有 `themePreference`/`storageKeys` 风格 |
| `react-intl`               | 运行时依赖（ICU runtime）                        | 中（key 字符串）                                                                 | 需 `IntlProvider` 包裹，全部直接 render 的测试要加 wrapper | 体积与定位不符                                                    |
| `@lingui/*`                | Vite 宏/编译链（oxc + linaria 生态），`.po` 目录 | 强（编译期提取）                                                                 | 需 mock 宏与运行时                                         | 在 vite 8 (rolldown) + linaria 上增加构建脆弱点                   |
| `i18next`                  | 运行时依赖 + 插件                                | 弱（key 字符串，需额外类型生成）                                                 | 需初始化与清理                                             | 配置面大，超出两条语言的需求                                      |

**决定：自研类型化消息目录**（约 200 行运行时），haze-ui 内置文案复用其
`LocaleProvider`。

### 3.2 haze-ui `LocaleProvider` 的接法

- 根节点（`src/index.tsx` 的 `Root`）挂
  `<LocaleProvider locale={locale}>`；`locale` 为 `'zh-CN'` 时 haze-ui 的
  `useStrings` 自动选 `zhCN`，`'en'` 用 `enUS`。`LocaleProvider` 同时设置
  `direction`（zh/en 均为 ltr）。
- 导入用普通命名导入（禁止 `import { LocaleProvider as LP }`
  这类别名——项目约定，Linaria/haze-ui 插件会坏）。
- `tests/setup.ts` 的 `haze-ui` mock 增加
  `LocaleProvider: ({ children }) => children`（以及 `zhCN: {}`/`enUS: {}`
  占位，若 mock 被 tree-shake 检查覆盖）。现有 mock 里 `Dialog`
  等对内置按钮文案的模拟保持现状，内置文案由真实库负责。

## 4. 模块与 API 设计

### 4.1 目录结构

```text
src/i18n/
  index.ts              # Locale 类型、t/useLocale/getLocale/setLocale/subscribe、
                        # LocaleBoundary、tPlural、format 函数；初始化顺序见 §4.3
  catalog/
    types.ts            # MessageKey、ParamsOf、Messages 辅助类型
    en/
      index.ts          # 合并各域导出为一个对象（唯一 source of truth）
      common.ts nav.ts coverage.ts time.ts errors.ts meta.ts
      blocks.ts transactions.ts address.ts contract.ts tokens.ts charts.ts
      broadcast.ts dev.ts tools.ts sql.ts signatures.ts ops.ts help.ts
    zh-CN/
      index.ts + 同名域文件（与 en 逐域同构）
  help/                 # 可选：长文（helpContent.ts 的 zh-CN 版本），单独波次
```

- **命名空间**：`域.语义` 小写点分（如
  `nav.blocks`、`coverage.level.live`、`tx.stateDiff.title`、`time.minAgo`）；禁止把页面编号/位置写进 key。
- **体积**：v1 两条目录静态 import 进主 bundle（英文目录≈现有文案量，中文等量）。W0 实测 gzip 后体积：若单条 >
  50 KB 或两条 > 80 KB，改为 `zh-CN` 动态 `import()`（切换时加载，失败回退 `en`
  并提示）——测量点设在 W0。

### 4.2 运行时 API

```ts
export type Locale = 'en' | 'zh-CN';

/** `en` 目录是 source of truth；zh-CN 必须满足 Record<MessageKey, string>（编译期缺 key 即报错）。 */
export function t<K extends MessageKey>(
  key: K,
  params?: ParamsOf<(typeof en)[K]>,
): string;

/** 复数：`Intl.PluralRules(locale)` 选 `key.one` / `key.other`（zh 两键同文案；校验要求两键都在）。 */
export function tPlural(
  baseKey: PluralBaseKey,
  count: number,
  params?: Record<string, string | number>,
): string;

export function getLocale(): Locale;
export function setLocale(locale: Locale): void; // 写 be:locale、document.documentElement.lang、通知订阅者
export function syncLocaleFromStorage(): Locale; // 备份恢复写完存储后应用，不重写存储
export function subscribeLocale(listener: () => void): () => void;
export function useLocale(): Locale; // useSyncExternalStore；无 Provider 也返回模块级值
```

- **类型推导**：`type MessageKey = keyof typeof enMessages`；`ParamsOf<S>`
  用模板字面量类型从 `{name}` 占位符提取参数名（如 `'Block #{n}'` →
  `{ n: string | number }`），零维护。缺参数在 DEV 下 `console.warn` 并保留
  `{name}`。
- **无 Provider 可工作**：`t()` 读模块级 `currentLocale`（默认
  `en`），现有几百个直接 `render(<View />)` 的测试不改。
- **订阅模型（实施后修正，见 §12）**：根组件 `Root` 调 `useLocale()`
  并包 haze-ui
  `LocaleProvider locale={locale}`，切换时外层壳与 haze-ui 组件（Toast 等 context 消费方）立即更新。但
  `@native-router/react` 的 `<View />` 返回缓存的 route element，
  **路由页面不会因根订阅而重渲染**——因此约定：渲染本地化文案、且不保证被订阅父组件重渲染的组件自己调用
  `useLocale()`（如
  `NavLinks`；各路由页面在各自波次外置时于组件顶部调用一次）。没有单独的
  `LocaleBoundary` 组件（见 §12）。
- **占位符格式**：`{name}`（与 haze-ui 内置的 `formatString`
  一致），不引入 ICU 语法（`{count, plural, ...}` 由 `tPlural` 处理）。

### 4.3 locale 解析、持久化与启动顺序

- **存储**：localStorage key `be:locale`（加入
  `STORAGE_KEY_MANIFEST`：`owner: 'src/i18n/index.ts'`，`includeInBackup: true`，与
  `be:theme` 一致；`localBackup` 的浏览器偏好白名单同步，恢复时调用
  `setLocale`）。读写走 `storageAccess`（localStorage 不可用时内存降级）。
- **首访检测** `resolveInitialLocale()`：存储值有效优先 → 否则
  `navigator.languages` 中第一个语言标签以 `zh` 开头 → `zh-CN` → 否则
  `en`。不请求地理位置、不做 `languagechange` 监听（后续项）。
- **启动顺序**（避免中英闪烁，参照
  `setDocumentThemeAttribute(readThemePreference())`）：`src/index.tsx`
  模块顶层同步
  `initLocale()`（解析 locale、`document.documentElement.lang = locale`、`currentLocale = ...`），再渲染
  `<LocaleBoundary>`；`LocaleBoundary` 包住 `LocaleProvider`（haze-ui）与现有
  `Root` 内容。
- **`DocumentTitle`**：`deriveDocumentTitle` / `deriveMetaDescription`
  改为从目录取文案（接受 `locale` 或内部读 `getLocale()`）；`DocumentTitle` 在
  `useLocale()` 变化时重跑 `sync()`（同时更新 `og:title` /
  `og:description`）。`tests/unit/ogMeta.test.tsx` 的英文断言保持。
- **设置入口**：Settings 弹窗（`RpcConfig.tsx` 的通用设置区）加「Language
  / 语言」选择（English / 简体中文），与 Theme、IPFS
  gateway 并列；切换立即生效并持久化。顶栏不新增独立按钮（保持已拥挤的 TopNavigation 不变）。

### 4.4 文案书写规则（硬约束）

1. **整句 key + 参数**：禁止拼接片段（`t('a') + ' ' + t('b')`）改变词序；`'Block #' + n`
   → `t('block.number', { n })`，en 文案必须与迁移前输出逐字一致。
2. **介词/单位随句子走**：`"{count} blocks behind"` 一个 key，不把 `blocks`
   拆出去。
3. **en 目录 = 迁移前原文**：保证现有英文断言不变（见 §5）。
4. **不翻译项**见 §2；域名、地址、哈希、`~` 前缀、`#` 前缀等符号原样保留。
5. 新增 UI 文案必须走目录；审查时检查（§6）。
6. JSX 中的 `<code>` 片段放参数（`t('tx.verifiedSource', { url })`
   不适用时拆成前后两段 + 参数位置保持），能用一颗 key 就不拆两段。

### 4.5 动态文案（时间 / 错误 / 标题）

- `src/util/format.ts`：`formatTimeAgo` 等改用 `time.*` key（或
  `Intl.RelativeTimeFormat(locale, { numeric: 'auto' })`，以英语输出与现有逐字一致为准——现有是
  `5 min ago` / `3 hours ago` / `2 days ago`，`Intl` 默认输出
  `5 minutes ago`，**优先用目录 key** 保持现状）；数字/金额格式化用
  `Intl.NumberFormat(locale)`，英文下输出不变。
- 错误文案：视图层的错误映射（`formatContractCallError`、`RpcFunctionError`、各类 toast 错误句子）走目录；后端
  `error` code 原样显示的场景保留 code，仅翻译我们自己的前缀/解释句。
- `metaDescribe.ts`：路由标题/描述用 `meta.*`
  key（例：`Block #{number} · {chain}`）；`FALLBACK_TITLE` 产品名不翻译。

### 4.6 复数

- 英文复数点（如 `1 day` / `N days`、`1 block` / `N blocks`）：目录提供
  `x.one` + `x.other` 两个 key；`tPlural('x', n)` 用
  `Intl.PluralRules(locale).select(n)`（`one` → `x.one`，其余 →
  `x.other`；zh-CN 两个 key 都写中文，规则统一不特例）。
- 目录校验测试要求 `one`/`other` 成对出现（key 后缀 `PluralBaseKey` 由
  `.*\.(one|other)$` 推导）。

## 5. 测试改造设计（决策 6 点名）

**核心原则：默认 locale 为 `en`，`en` 目录与今天的英文逐字一致。**
因此现有约 640 处 `getByText` / 大量 `toContain`
断言**继续钉住英文文案**（英文仍是 source of
truth；诚实度 caveat「改文案是刻意行为」的性质保留），预计 ≥95% 的既有测试**一行不改**。

### 5.1 既有测试

- 不重写断言、不删断言、不把 `getByText(...)` 一律换成 `getByTestId(...)`。
- 需要改的仅限两类：
  1. 迁移时把原先「拼接出来的句子」变成整句 key，若英文拼接与 `t()`
     输出有空格/标点差异 → 以迁移前实际渲染输出为 en 目录文本，断言不动；
  2. `tests/setup.ts`：`beforeEach(() => setLocale('en'))`（复位 zh-CN 抽查留下的状态）；`vi.mock('haze-ui')`
     增加 `LocaleProvider` 透传 mock。
- 新增 `data-testid` 只在没有稳定选择器的新结构与 zh 抽查需要时补。

### 5.2 新增测试

| 文件                                                | 内容                                                                                                                                                                                                             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/i18nCatalog.test.ts`                    | en ↔ zh-CN key 集合完全相等；每条非空；占位符集合一致；`t()` 插值与缺参保留占位符；`tPlural` 选键；`alt` 复数 key 成对；`dataCoverage` 每个路由 detail 在两种语言下存在且非空；若含 Help：每个 topic 在双语非空  |
| `tests/unit/i18nLocale.test.ts`                     | `resolveInitialLocale`（storage 优先 / `zh` 浏览器自动 / 其它 `en`）；`setLocale` 写 `be:locale`、设 `<html lang>`、通知订阅者；storage 不可用降级；`useLocale` 无 Provider 返回模块级值；`t()` 无 Provider 可用 |
| `tests/unit/i18nZh*.test.tsx`（或并入现有页面测试） | 每个迁移波次 3–6 条代表断言：`setLocale('zh-CN')` 后渲染，断言中文固定文案与参数插值（如 `区块 #12`、`余额变化`）、coverage 词汇（`实时`/`抽样`/`部分`）与徽章、状态页                                           |
| `tests/unit/ogMeta.test.tsx`（扩展）                | zh-CN 下 `document.title` / `og:title` 为中文且保留链名/哈希前缀；切换 locale 后重算；en 断言保留                                                                                                                |
| `tests/unit/localBackup*.test.ts`（扩展）           | `be:locale` 进备份、恢复后 `setLocale` 生效                                                                                                                                                                      |

- 浏览器冒烟清单（真实 Chromium，每波或收尾）：Settings 切到中文即时生效、刷新与深链保持、`<html lang="zh-CN">`、`document.title`
  中文、haze-ui Dialog 按钮（确认/取消）中文、各页 1280 /
  390 无横向溢出（中文长度与 CJK 断行）。

### 5.3 诚实度契约

- `tests/unit/dataCoverageManifest.test.ts` 扩展为**双语**检查：每条路由的
  `detail`
  在 en 与 zh-CN 都存在、非空；coverage 等级词汇表（§8）在两语言下键值对应；英文 caveat 断言原样保留，中文新增等价断言（中文文案同样被钉死）。
- 中文文案同样遵守诚实度模型：`partial`
  不写成完整、空不等于不存在、未匹配不写「安全」、预计时间带 `~`。

## 6. 守卫与审查

- `pnpm i18n:check`（`tsx` 小脚本或直接以 `i18nCatalog.test.ts`
  承担）：key 平齐、占位符一致、无空值；可选扫描源码 `t('…')`
  调用确认无拼错的 key（类型已覆盖）、无未使用 key（低优先级）。
- **不进 eslint**：全量检查 JSX 文本的规则误报高（代码/符号/技术词），v1 用测试守卫 + 审查清单。
- PR 审查清单：新增/改动界面文案是否走目录；en 目录是否保持原文（若刻意改文案，测试断言同步改并说明）；中文是否遵守 §8 术语与诚实度词汇；是否引入拼接句子。

## 7. 迁移波次

按路由/依赖顺序；每波独立可合并，出波即绿（`typecheck` + `lint` +
`vitest --changed`；改 tests 时全量
`--maxWorkers=4`；涉及页面时真实浏览器抽查）。

| 波次                                | 范围                                                                                                                                                                                                                                                                 | 主要产出                                                                | 验收                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **W0 基础设施**                     | `src/i18n/*`、`be:locale`、`LocaleProvider` 接线、Settings 语言切换、`DocumentTitle` 改动（仅壳层 key）、`tests/setup.ts`                                                                                                                                            | 目录骨架 + 运行时 + 完整性/解析测试；实测目录体积决定是否动态加载 zh-CN | en 全绿、零既有断言改动；切 zh-CN 后顶栏/语言选择器/haze-ui Dialog 按钮中文；刷新保持 |
| **W1 诚实度与状态层**               | `CoverageBadge`、`PageCoverageBadge`、`dataCoverage.ts`、`NotFound`、`RouterError`、`LoadingState`、`BackendOfflineState`、`SetupRequiredScreen`、`ErrorBoundary`、`ChainResetBanner`、通用 toast                                                                    | coverage 词汇表 + 全路由 detail 双语；双语 manifest 测试                | 英文断言不变；zh 词汇与 detail 抽查；`dataCoverageManifest` 双语通过                  |
| **W2 壳层 + Blocks + Transactions** | `TopNavigation/*`、`CommandPalette`、`SearchBox`、`ChainSelector`、`ThemeToggle`、`RpcSettingsEntry`、`Home/Landing`、`Home`、`Blocks/*`、`Transactions/List`、`Pending`、`Detail`（含 7.1–7.4 全部卡片）、`StateDiff`/`BalanceChanges`/`CallTrace`/`OpcodeTrace` 等 | 对应域目录 + zh 抽查                                                    | 页面测试全绿；zh 抽查；390px                                                          |
| **W3 Address**                      | `Address/index`、`addressView/*`、holdings/approvals/transactions/deep scan/index-source/label editor/phishing                                                                                                                                                       | 同上                                                                    | 同上                                                                                  |
| **W4 Contract**                     | `Contract/*`（Info/Source/ABI/Events/Storage/Interact/Proxy/CompileVerify/Artifact/Inferred ABI/Read-all/Diamond）                                                                                                                                                   | 同上                                                                    | 同上                                                                                  |
| **W5 其余视图**                     | `Tokens`、`Token`、`Charts`、`Broadcast`、`Dev`、`Tools`、`Sql`、`Signatures`、`Ops`（含 metadata packs 卡）、`Coverage/Legend`、`Help` 索引                                                                                                                         | 同上                                                                    | 同上                                                                                  |
| **W6 动态文案与长文**               | `format.ts` 时间/数字、`formatContractCallError` 等错误格式化、`metaDescribe.ts`、`helpContent.ts` 全文（目录 `help.*` 或 `src/i18n/help/`）                                                                                                                         | 时间/错误/标题/Help 双语                                                | `ogMeta` 双语；时间/错误 zh 抽查；Help 双语非空                                       |

- 顺序理由：W1 先做因为测试钉子最密、最能验证「en 不变 +
  zh 新增」的流水线；W2–W5 按用户访问路径；W6 的 Help 长文篇幅最大、依赖最少，放最后（也可提前独立成波）。
- 规模（估计）：~150 个含文案文件，1,500–2,000 条 key；W2–W5 是量的主体，每波 20–50 文件。

## 8. 术语与诚实度词汇

### 8.1 coverage 等级词汇（固定，`CoverageBadge` / legend / `dataCoverage` 共用）

| code（不翻）       | English            | 简体中文         |
| ------------------ | ------------------ | ---------------- |
| `live`             | Live               | 实时             |
| `cached-immutable` | Cached (immutable) | 已缓存（不可变） |
| `discovered`       | Discovered         | 发现             |
| `sampled`          | Sampled            | 抽样             |
| `partial`          | Partial            | 部分             |
| `unavailable`      | Unavailable        | 不可用           |

### 8.2 关键术语（节选；翻译时以此为准）

| English                                    | 简体中文                                                      |
| ------------------------------------------ | ------------------------------------------------------------- |
| block / transaction / event log            | 区块 / 交易 / 事件日志                                        |
| pending (tx) / mempool                     | 待处理（交易）/ 待处理池                                      |
| contract / verified / unverified           | 合约 / 已验证 / 未验证                                        |
| source code / ABI / storage layout         | 源代码 / ABI / 存储布局                                       |
| proxy / implementation / beacon / facet    | 代理 / 实现合约 / 信标 / 分面（facet 首次出现可保留英文注解） |
| state diff / balance changes               | 状态变更 / 余额变化                                           |
| call trace / opcode / revert               | 调用追踪 / 操作码 / 回滚（revert）                            |
| read / write contract                      | 读取合约 / 写入合约                                           |
| signature / selector                       | 签名 / 选择器                                                 |
| token / holder / transfer                  | 代币 / 持有者 / 转账                                          |
| deep scan / watch subscription             | 深度扫描 / 监听订阅                                           |
| coverage / partial / gap                   | 覆盖度 / 部分 / 缺口                                          |
| nonce / gas / gas price                    | nonce / gas / gas 价格                                        |
| impersonate / snapshot / reset（dev node） | 模拟身份 / 快照 / 重置                                        |
| artifact (build)                           | 构建产物                                                      |

### 8.3 诚实度措辞（中文同样必须遵守）

- 未匹配钓鱼集 ≠ 安全：不出现「该地址安全」类表述；命中只写警示与来源。
- 空 ≠ 不存在：覆盖度未知处写「未扫描/未覆盖」，不写「没有」。
- 缺口保持缺口：`partial` 的扫描结果用「部分」/「未完成」标注。
- 预计时间只写 `~` 加抽样斜率，不写确定的秒数。
- 数据来源/时间可见：来源徽章与时间戳保留。

## 9. 风险与缓解

| 风险                                       | 缓解                                                                                    |
| ------------------------------------------ | --------------------------------------------------------------------------------------- |
| 643+ 处文案断言被迁移破坏                  | en 目录逐字保留原文；各波只跑定向 + `--changed`，改 tests 时全量；不重写断言            |
| 组件测试无 Provider                        | `t` 读模块级 locale；`useLocale` 无 Provider 返回模块级值；Provider 只在根挂            |
| 拼句导致中文语序/空格错乱                  | 规则：整句 key + 参数；审查清单；占位符一致性测试                                       |
| 中文文案更长、CJK 断行导致 390px 溢出/挤压 | 每波浏览器 390px 冒烟；长按钮/标签优先允许换行而非截断；发现溢出即修样式                |
| 目录体积                                   | W0 实测 gzip 后的 en + zh-CN；超阈值改动态加载 zh-CN，加载失败回退 en                   |
| haze-ui 内置串遗漏                         | W0 接 `LocaleProvider` 并验证 Dialog/Toast/Select/Pagination；mock 补透传 Provider      |
| 诚实度词汇漂移                             | §8 固定词汇表 + `dataCoverageManifest` 双语测试钉住                                     |
| 初始化语言闪烁                             | `index.tsx` 顶层同步 `initLocale()` 设 `html lang`（与 theme 相同做法），首次渲染前完成 |
| 备份/恢复与 locale 不同步                  | `be:locale` 进 `STORAGE_KEY_MANIFEST` + 备份；恢复后调用 `setLocale` 重渲染；测试覆盖   |

## 10. 验收标准

- Settings 内可切换 English
  / 简体中文；即时生效；刷新、深链、备份恢复后保持；`<html lang>` 与
  `document.lang` 同步；`document.title` / `og:title` / `og:description`
  随语言与路由变化。
- haze-ui 组件内置文案（确认/取消、关闭、占位符、分页等）随语言切换。
- 全部界面、状态页、错误态、coverage 词汇与 `dataCoverage`
  detail、时间/错误/标题、Help 长文有中文；英文目录与迁移前逐字一致（差异为零，除 §2 列出的不翻译项）。
- `i18nCatalog.test.ts`、`i18nLocale.test.ts`、各波 zh 抽查、`dataCoverageManifest`
  双语、`ogMeta` 双语通过；既有英文断言零删除。
- 真实浏览器冒烟：切语言、刷新保持、深链标题、haze-ui
  Dialog 中文按钮、1280/390 无横向溢出、无 console 错误。
- `pnpm typecheck`、`pnpm lint`、`pnpm build` 通过；改动 `tests/` 时全量
  `vitest --maxWorkers=4` 通过。
- ADR 已追加（消息目录结构 + locale 策略）；`docs/CONFIG.md`（`be:locale`
  与备份行为）、`README.md`、`CHANGELOG.md` 更新。

## 11. 决策（2026-12-24 确认：全部按推荐默认）

| #   | 决策                                                               | 确认结果                                                                    |
| --- | ------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| 1   | 自研目录 vs 引入 react-intl / lingui / i18next                     | **自研**（零依赖、强类型、无需 Provider；见 §3）                            |
| 2   | 首访语言策略                                                       | **默认 en；浏览器语言以 `zh` 开头时首访自动 `zh-CN`**；显式选择后以存储为准 |
| 3   | Help 长文（346 行）是否纳入 v1                                     | **纳入，W6 单独一波**（可与 W5 合并，若想早做也可提前）                     |
| 4   | `metadataPackCatalog` / `rpcPresets` 描述是否翻译                  | **v1 不翻**（第三方数据/配置内容，结构上可迁移）                            |
| 5   | `be:locale` 是否进备份                                             | **进**（与 `be:theme` 一致）                                                |
| 6   | 静态 HTML 壳（`index.html`、`og-meta.ts`、`manifest.webmanifest`） | **保留英文**（本地工具的分享卡片/安装名；浏览器内动态 title/meta 已本地化） |
| 7   | 语言切换器位置                                                     | **Settings 弹窗**（通用设置区），顶栏不新增按钮                             |

## 12. 实施偏差记录

### W0（2026-12-24）

- **没有单独的 `LocaleBoundary` 组件**：`useLocale()` 订阅在 `src/index.tsx` 的
  `Root` 里直接调用、并自己包 haze-ui `LocaleProvider`——若用包 `{children}`
  的边界组件，React 会因 children 元素引用不变而跳过子树重渲染。
- **路由页面需自订阅（浏览器冒烟发现）**：`@native-router/react` 的 `<View />`
  返回该次导航缓存的route element（`useSyncExternalStore`
  的快照，元素引用稳定），所以根组件重渲染时
  `<DocumentTitle/>`/`ConnectionStatus`/`CommandPalette`/haze-ui
  Toast 都会更新，但**页面组件本身不会重渲染**（`Home` 里的
  `TopNavigation`/`NavLinks` 不更新，只有自带 `useLocale()` 的 `RpcConfig`
  与 context 消费方更新）。修正：`NavLinks` 自己调用
  `useLocale()`；约定任何渲染本地化文案、且不保证被已订阅父组件重渲染的组件都调用
  `useLocale()`（各路由页面在 W2–W5 外置时于顶部调用一次；页面重渲染会生成新的子元素树，整页文案更新且保留状态）。`React.memo`
  组件（目前只有 `events/eventTable/EventRow`）被本地化时同样需自己调用
  `useLocale()`。
- **目录体积**：W0 两条目录源码约 3 KB（W2–W5 完成后复测是否超过 §4.1 的 50
  KB 阈值；未到阈值则继续静态 import）。
- **W0 顺带外置了 `nav.*`
  与 Settings 语言区**（原计划 W2 的壳层）：切换后需要立即可见的验证面，W2 剩余的壳层文案照常进行。
- **`metaDescribe` 标题仍为英文**：`deriveDocumentTitle` /
  `deriveMetaDescription` 接受保留参数 `_locale`（由 `DocumentTitle`
  传入并作为 effect 依赖，切换时重跑），目录化的标题在 W6 落地。
- **`tPlural` / `pluralKey`
  已实现但暂无复数 key**：首个复数文案出现时（W2/W6）再加 key 并补选键测试；目录测试已强制
  `.one`/`.other` 成对出现。
- **`be:locale` 是备份 v4 里的追加字段**（`browser.locale`，未选过为
  `null`；旧备份缺该字段按 `null` 解析，不升
  `BACKUP_VERSION`）；`executeRestore` 写完存储后立即
  `syncLocaleFromStorage()`。
- **测试基线重置**：`tests/setup.ts` 每个用例前移除 `be:locale` 并
  `syncLocaleFromStorage()` （不写存储），默认回到 `en`；haze-ui mock 补
  `LocaleProvider` 透传。

### W1 诚实度与状态层（2026-12-24）

- **`dataCoverage` 改为 key 驱动**：`RouteCoverageDeclaration` 的 `detail`
  字段换成 `detailKey`（类型
  `Extract<MessageKey, 'coverage.route.*'>`），19 条路由 detail 全部迁入
  `catalog/{en,zh-CN}/coverage.ts` 的 `coverage.route.*`；`dataCoverageProps()`
  经 `t()` 按当前 locale 输出。`dataCoverageManifest`
  测试改为**双语**非空检查（en 与 zh-CN 下 detail 均 > 20 字符），`detailKey`
  必须是 `coverage.route.` 前缀。
- **coverage 词汇**：`COVERAGE_WORDS` 替换为
  `coverageWord(level)`（`coverage.word.*`）， `aggregateCoverage` 的 label 走
  `coverage.label`（`Data coverage: {level}` /
  `数据覆盖度：{level}`）。**英文词保持迁移前原文**（`live`/`cached`/`discovered`/…，与§8.1 表格的 首字母大写 /
  “Cached
  (immutable)” 写法不同——en 目录必须是迁移前逐字原文，既有断言零改动）；中文词按 §8.1（`实时`/`已缓存（不可变）`/`发现`/`抽样`/`部分`/`不可用`）。
  `Coverage/Legend` 的等级词随语言切换，定义/示例正文仍为英文，留待 W5。
- **状态层组件**：`NotFound`、`RouterError`、`LoadingState`、`ErrorState`/`EmptyState`/
  `BackendOfflineState`、`SetupRequiredScreen`、`ErrorBoundary`、`ChainResetBanner`
  全部接目录并自调 `useLocale()`（W0 的路由页面订阅约定）。`ErrorBoundary`
  是类组件：新增函数式 `ErrorBoundaryFallback` 子组件订阅 locale。
- **`ChainResetBanner` 复数与拼接**：计数单位用 `tPlural` 的 `.one`/`.other`
  对（`chainReset.unit.*`）；成功 toast 的两句由 `chainReset.toastJoin`（en
  `{first} {second}`、zh
  `{first}{second}`）拼接，避免在组件里写死中英文句间空格。403 指引用新的
  `errors.adminTokenRequired`（英文与 `util/adminGate.ts` 的
  `ADMIN_TOKEN_REQUIRED_MESSAGE` 逐字一致）；`adminGate`
  常量与其他调用点留给 W6，`describeApiError` 的默认 short
  guidance 仍为英文（W6 处理）。
- **通用 toast / 复制反馈**（W1 一并向状态层收口）：`util/clipboard.ts` 的
  `toastCopy` 默认文案（`toast.copy*`）、`util/pwa.ts`
  更新提示（`toast.update*`/`toast.reload`）、 `CopyButton` 与
  `useCopyLabel`（`common.copy`/`common.copied`/`common.copyFailed`）。
- **富文本占位符**：`locale.ts` 新增 `getMessageTemplate(key)`，新增
  `src/i18n/rich.tsx` 的
  `richMessage(key, nodes)`——把占位符替换为 React 节点（如
  `<code>`）并保留目标语言的词序；用于 `SetupRequiredScreen`
  的 HTTPS 提示（`{url}` / `{dev}`）。
- **新目录域**：`common.ts`、`coverage.ts`、`errors.ts`、`notFound.ts`、`routerError.ts`、
  `backendOffline.ts`、`setup.ts`、`chainReset.ts`、`toast.ts`（en /
  zh-CN 同构）。
- **未在 W1 处理的相邻壳层**：`ServiceSetup` 的 `DiscoveryGate` /
  `ScanningScreen` / `DegradedModeBanner` / `SwitchedBackendBanner` /
  `ConnectionStatus` 属于壳层，随 W2 壳层波次迁移；`ErrorState`
  调用点传入的具体错误句子随各自视图波次迁移。

### W2 壳层 + Blocks + Transactions（2026-12-24）

- **目录域**（en / zh-CN 同构，均已接入 `index`）：新增 `shell`（52）、`home`（125）、
  `blocks`（90）、`transactions`（87）、`txCards`（168）、`rpcConfig`（91）、
  `palette`（27）、`search`（57）、`ui`（46），`common` 增 `chainPageInfo`。
  全目录 **860 key**；实测 JSON en 58.6 KB / zh 41.2 KB，gzip en 17.4 KB / zh 19.4 KB /
  合并 36.9 KB（低于 §4.1 的「单 50 KB / 合并 80 KB」阈值，继续静态 import）。
- **范围扩展（相对 §7 原表）**：`/search` 页与 `Search/degradedReasons.ts` 一并纳入 W2
  （原 W2 只列 `SearchBox`，W5 也未列入 `/search`）；共享 UI 原语
  `DataTable`/`Pagination`、`RefreshButton`、`TxStatusBadge`、`NewBlocksNotice`、
  `AddressQr`、`RawJson`、`UnitToggle`、`SegmentedProgressBar`、`TokenOverviewFacts`、
  `NftThumb`、`TracedProgress` 在 W2 用新 `ui.*` 域一并外置（W2 页面依赖它们，
  W3–W5 直接复用）；`common.chainPageInfo` 统一各链页
  `{chain} • Chain ID: {id}` 副标题。
- **共享组件与跨域 key**：`internalTxnsShared.tsx` 的模块级常量 `TRUNCATED_LIST_NOTE`
  删除，改为自订阅的 `TruncatedListNote` 组件；`src/views/Address/InternalTxns.tsx`
  （W3 文件）做了已批准的 1 行切换以免 Address 卡在旧英文。Blocks / Transactions
  共享的字段（`blocks.field.*`、`nav.*`、`txCards.label.*` 等）跨域复用，避免重复定义。
- **浏览器冒烟抓到的布局问题**：中文「搜索」按钮在 1280px 顶栏被 flex 压缩成两行竖排
  （英文 Search 无断行点所以未暴露）；`topNavigation/styles/search.ts` 的
  `searchRow` 加 `button { flex-shrink: 0; white-space: nowrap; }`。
- **动态文案提前落地**：`gasWindowLabel()`（`services/gasHistory.ts`）原属 W6，但它是
  Home Gas 面板的可见标签；W2 在调用期用 `t()` 输出 `home.gas.window.*` /
  `home.gas.windowNoBlocks`（en 输出与旧实现逐字一致，`gasHistory.test.ts` 未改）。
- **壳层细节**：`ThemeToggle` 的 zh 标签把内部 mode 值也译为「浅色/深色/跟随系统」
  （`shell.themeMode.*`）；`CommandPalette` 去掉包住带文案动作的 `useMemo`，
  `actions`/`filtered` 随 locale 重算；`Search` 页错误态改存消息生成函数，
  切换语言时可见错误同步重译。`errors.adminTokenRequired` 的 zh 与设置弹窗用词对齐为
  「管理员令牌」。
- **英文逐字保持**：普通英文断言零改动；`ChainSelector` 的 `Found5 chains`（旧 JSX 文本
  节点间缺空格）与 Search 选择器的 `Chain ID:{id}` 无空格都按旧输出保留，并加注释/测试钉住。
- **恢复/未覆盖项**：`format.ts` 相对时间（`just now`、`4 min ago`、
  `Dec 24, 2026…`）、`evmDisassemble` 操作码描述、`UsdValue` 价格时间 title、
  `metaDescribe` 标题仍英文（W6）；`views/index.tsx` 的 `ContractSkeleton` 文案随 W4；
  `Coverage/Legend` 正文、其余视图在 W3–W5。
- **测试与验证**：新增 8 个测试文件
  `tests/unit/i18nW2{Shell,Home,Blocks,TxCards,TxCore,RpcConfig,SearchPalette,Ui}.test.tsx`
  （48 用例）；既有 66 个相关测试文件 762 用例未改一字，全绿；`pnpm typecheck`、
  `pnpm lint`（0 errors）、`pnpm build`、全量有界 `vitest --maxWorkers=4` 通过；
  真实浏览器（Anvil 1.7.1 + 一次性 DuckDB）验证 Home 页即时切换 zh、
  Home/Blocks/Block 详情/Transactions/交易详情/Pending/Search/命令面板/链选择器/Settings
  弹窗中文、390px 7 个页面无横向溢出、无 console 错误。

### W3 Address（2026-12-25）

- **目录域**（en / zh-CN 同构，均已接入 `index`）：新增 `address`（200）、`addressActivity`
  （178）、`addressScan`（57）；全目录 **1,295 key**；实测 JSON en 94.2 KB / zh 93.1 KB，
  gzip en 25.5 KB / zh 28.3 KB / 合并 53.8 KB（仍低于 §4.1 的单 50 KB / 合并 80 KB 阈值，
  继续静态 import）。
- **范围**：地址页全部自有文案（19 个源文件）——`index.tsx`（页头/ENS 行/覆盖度/钓鱼警告/
  概览 InfoGrid/活动 tabs/交易表/CSV 导出/外部索引与回退提示）、`coverage.ts`（全部按来源
  detail 与 `windowPhrase`）、`summaryStats.ts`（`Block {block}`）、`sectionAnchors.ts`、
  `addressView/{AddressLabelRow,HoldingsList,InvalidAddressError,SectionAnchorNav,SummaryStatsRow}`、
  `CrossChainStrip`、`KnownTokens`、`TxFilterBar`、`TokenTransfers`、`InternalTxns`、
  `NftHoldings`、`BalanceHistory`、`approvals`、`DeepScan`、`IndexSourceControl`。所有顶层
  页面/面板调用 `useLocale()`；`activityTabs` / `directionLabel` 在 render 期构造，模块级
  标签表改为 key 表 + 调用期 `t()`（`deriveAddressCoverage` / `deriveAddressSectionAnchors` /
  `formatSeenBoundary` 签名不变）。
- **集成期修正**：
  - 目录值必须 trim（`i18nCatalog` 断言）。删除重复的 `address.tokenOverview.rawUnitsNote`
    （原值带前导空格），改用既有 `ui.token.rawUnitsNote` 并在 JSX 保留原前导空格；
    `InternalTxns` 的 `scopeNote` / `scopeDeeper` / `scopeTail` 合并为整句 `scopeNote` 与
    `scopeNoteWithDeeper`（带 `{count}`），英文输出逐字不变且 zh 无多余空格。
  - zh 用词：`address.tx.col.from/to` 用「发送方/接收方」（与 TokenTransfers/InternalTxns
    一致）；`address.coverage.labels.saved` 改为「浏览器后端的本地数据库」；
    `addressActivity.tokenTransfers.windowCappedBlocks` 改「区块窗口（已达扫描上限）」；
    `sourceUnknown` 统一「外部区块浏览器」；`addressScan.hint.backendLifetime` 补
    「（本地进程）」并同步 `i18nW3Scan` 断言。
- **英文逐字保持的怪癖**：`address.tx.partialHistory` 保留 ` - ` 半角连字符、
  `address.holdings.row.onChain` 的参数拼接顺序、`address.tx.zeroBalance.*` 的
  `{head}` 无空格拼接、`address.phishing.detailWithLabels`（en 半角括号 / zh 全角括号）、
  `address.tx.pageInfo` 的 `•` 与 `第 1 / 1 页 • 至少发现 5 笔交易` 等；`tPlural` 仅用于
  `address.crossChain.onNetworks`。
- **诚实度**：钓鱼警告仅在命中时渲染且不含安全声明；holdings / tx history / index source /
  deep scan 的「部分、未知、可能缺失、不是空结果、ETA 仅 ~ + 采样速率、外部索引源同意提示」
  措辞均保留；服务端 catalog `notes`、探测与任务错误文本按 §2 不翻。
- **冒烟中发现的既有缺陷（与 W3 无关，未修）**：
  1. 深度扫描完成后，`GET /api/chains/:chainId/addresses/:address/transactions` 返回
     `reason: 'deep-scan'`（`src/routes/addresses.ts:268`），但前端
     `txUnavailabilityReasonSchema`（`src/types/addressTransactions.ts`）的枚举缺该值 →
     地址页交易/内部交易查询抛 `Unexpected address transaction payload`，覆盖度显示「不可用」。
     后端测试 `tests/unit/addressScanRoutes.test.ts:718` 期待该值，前端无对应测试。
  2. `POST .../addresses/:address/scan` 对 pending 任务返回 `cursorBlock: -1`（服务端哨兵），
     前端 `parseScanJob` 用 `nonNegativeInteger` 拒绝负值 → 点击「开始深度扫描」立即报
     `Malformed scan job response`（任务实际在后台运行并完成；重载后 `GET .../scan` 正常）。
     两者均在 HEAD（commit 137e80d）复现，不属 W3。
- **未覆盖 / 留待**：`formatDateTime` / `formatRelativeTime`（`Dec 25, 2026…`、`just now`、
  时间线 `33 min ago`）、`describeApiError` 的 403 指引后缀等服务/工具文案仍英文（W6）；
  服务端 `error` 字符串原样显示。
- **测试与验证**：新增 `tests/unit/i18nW3Address.test.tsx`（6）、`i18nW3Activity.test.tsx`
  （7）、`i18nW3Scan.test.tsx`（16），共 29 用例；相关既有 19 文件 358 用例零改动全绿；
  全量 `vitest run --maxWorkers=4` 454 文件 6,163 通过 / 2 跳过；`pnpm typecheck`、
  `pnpm lint`（0 errors / 95 既有 warnings）、`pnpm build` 通过；真实浏览器
  （Anvil 1.7.1 + 一次性 DuckDB + 部署 ERC-20/ERC-721 与 Multicall3）验证 en→zh 即时切换、
  页头/概览/覆盖度徽章/标签编辑器/Approvals 行与历史/余额历史/NFT/筛选栏校验/内部交易空态/
  索引源面板/深度扫描完成态（刷新后）/390px 概览与内部交易无横向溢出、无 console 错误。

### W4 Contract（2026-12-25）

- **目录域**（en / zh-CN 同构，均已接入 `index`）：新增 `contract`（176）、`contractInteract`
  （144）、`contractVerify`（85）、`contractEvents`（181）、`contractStorage`（68）；全目录
  **1,949 key**；实测 JSON en 141.3 KB / zh 139.8 KB，gzip en 37.1 KB / zh 40.6 KB / 合并
  **77.7 KB**（仍低于 §4.1 的单 50 KB / 合并 80 KB 阈值，继续静态 import；已逼近 80 KB，
  W5/W6 完成后须复测，超出即按 §4.1 改 zh-CN 动态 `import()` + 失败回退 en）。
- **范围**：`Contract/*` 全部自有文案（Info/Source/ABI/Events/Storage/Interact/Proxy/
  CompileVerify/Artifact/Inferred ABI/Read-all/Diamond）以及共享组件
  `src/components/storage/**`、`src/components/events/**`、`RpcFunctionError`、
  `wrongRouteCopy`、`views/index.tsx` 的 `ContractSkeleton`、`util/storageSlots` 的
  `validateMappingKey` 错误。
- **集成期修正 / 调用期解析**：
  - `wrongRouteCopy` 的 `NO_ON_CHAIN_CODE_CAVEAT` 常量改为调用期 `noOnChainCodeCaveat()`
    （`Token/index.tsx` 仅做 1 行切换）；`Contract` 的 403 改用 `errors.adminTokenRequired`。
  - 模块级标签表改为 key 表 + 调用期 `t()`：`resolveProxyImplementation`
    （`proxyTypeDisplayLabel` / `proxyKindLabel` / `proxyViaLabel`）、`eventTable/sort.ts`
    的 `defaultSortOptions`（由常量改为函数，`EventTable` 在 render 期解析默认值）、
    `AbiListPanel` 的 `categoryLabel`。`EventRow`（`React.memo`）自订阅 `useLocale()`。
  - `ContractInteract` 的区块错误状态改为布尔值（切换语言时可见错误同步重译）；撤销意图
    选择改为 render 期解析（`resolveRevokeTarget`），撤销摘要随 locale 即时更新；revoke
    汇总文案在 `revokeIntent` 调用期取 key。
  - 事件快速创建 toast 用完整句式 key（避免目录值首尾空白），重叠警告用 `richMessage`
    保留 `<strong>` 警示词；`tPlural` 用于 read-all、ABI 校验条目、错误定义说明等确有
    单复数分支处（event sort 的 header 等保持旧单一形式）。
  - `CompileVerifyPanel` / `SourcifyVerifyPanel` / `ManualVerifyPanel` 的
    `describeSubmitError` fallback 走 `t()`（`verifyShared` 本体只翻「API 不可达」整句，
    不改签名与错误透传）；`stateOverrideInput` 错误/警告改 key 化。
  - 冒烟夹具发现未验证合约 ABI 推断、proxy 检测卡与 `unverified` 代理（无 source
    metadata）时的 Storage 布局区分均按现有逻辑工作；`StorageExplorer` 的代理脚注由
    `layoutAddress !== address` 决定（单测覆盖）。
- **英文逐字保持**：普通英文断言零改动；`EventRow` 的 `Raw log for block {block}, log
  index {logIndex}`、read-all 单复数、`Multicall3` 回退句、`t('contract...)` 的撇号转义等
  均与迁移前逐字一致。`validateMappingKey` 的错误串也在 en 原样保留（`storageSlots.test`
  未改）。
- **留待 W6**：`describeCallError` / `buildCastCommand` / `buildViemScript` 的 reason 串、
  `parseStateOverride` 的 `details`、`abiRiskScan` 的 flag label/detail、
  `formatContractCallError`、时间格式化、`metaDescribe` 标题与 Help 长文仍英文。
- **冒烟中发现的既有缺陷（与 W4 无关，未修）**：`IndexingRangeManager` 方向徽章 SVG
  `path d="M5 12l12M19 12"` 非法（Events 标签页 console 报
  `Error: <path> attribute d: Expected number`）；该错误在 HEAD 即存在，未修。
- **测试与验证**：新增 `tests/unit/i18nW4CoreVerify.test.tsx`（4）、
  `i18nW4EventsStorage.test.tsx`（8）、`i18nW4Interact.test.tsx`（7），共 19 用例
  （含 live `act(() => setLocale('zh-CN'))` 切换）；相关既有测试文件零改动全绿；
  全量 `vitest run --maxWorkers=4` 457 文件 / 6,182 通过 / 2 跳过；`pnpm typecheck`、
  `pnpm lint`（0 errors / 95 既有 warnings）、`pnpm build` 通过；真实浏览器
  （Anvil + 一次性 DuckDB，Vault 已验证 / UnverifiedBox 未验证 / 代理地址）验证：
  Vault 概览/源代码/ABI/事件（范围管理、覆盖率、筛选、排序、表格、raw log 展开、分页）/
  存储（实时值、槽位复制、tooltip）/交互（read-all、区块校验、名称筛选空态、可支付写表单、
  状态覆盖、节点发送、复制按钮）；UnverifiedBox 的推断 ABI 横幅/风险扫描/guessed chip/
  Custom ABI 面板/三类验证面板；代理页代理检测卡与存储；EOA 的 not-a-contract 文案；
  Settings 弹窗 en↔zh 即时切换（主页面同步重译）；390px 7 个页面/标签无横向溢出；
  无 W4 新增 console 错误。

### W5 其余视图（2026-12-25）

- **目录域**（en / zh-CN 同构，均已接入 `index`）：新增 `tokens`（80，含 `tokens.*` 与 `token.*`）、
  `contractsList`（16）、`charts`（46）、`broadcast`（57）、`dev`（172）、`tools`（40）、`sql`（26）、
  `signatures`（23）、`ops`（191，含 Metadata packs 卡与 Labels CSV）、`adminConsole`（2）、`help`（20）；
  另扩展 `coverage`（+21 图例键）、`common`（+`unknownError`）、`settings`（+`language.loadFailed`）。
  全目录 **2,645 key**（W5 新增 696）。
- **体积与 zh-CN 动态加载（§4.1 阈值）**：W5 后实测 JSON gzip en 51.4 KB / zh 56.3 KB / 合并
  107.7 KB，超过「合并 > 80 KB」阈值（en 也略超 50 KB）。按 §4.1 将 zh-CN 目录改为按需
  `import('./catalog/zh-CN')`：`locale.ts` 不再静态 import zh-CN；`preloadLocale(locale)` 供启动
  前预载，`requestLocale(locale)` 返回可失败的 Promise（Settings 切换失败时 toast 并保持当前语言），
  `setLocale(locale): void` 保持同步签名（zh 未加载时先加载后应用，失败静默保持原语言），
  `syncLocaleFromStorage()` 在恢复 zh 时触发加载；未加载期间查询回退 en，不会渲染裸 key。
  `src/index.tsx` 在首次渲染前 `await preloadLocale(initialLocale)`，失败则 `resetLocaleToEnglish()`
  并 toast。`tests/setup.ts` 的 `beforeAll` 预载 zh-CN 以保持既有同步 `setLocale` 测试；新增
  `tests/unit/i18nLocaleLazy.test.ts`（2：按需加载后才切换、chunk 失败保持 en 并拒绝）。
  构建产物出现独立 `zh-CN-*.js`（195 KB / gzip 58.1 KB）。en 单目录 gzip 51.4 KB 略超 50 KB；
  W6 Help 长文会继续增长，若需进一步压缩 initial bundle 可将低访问域（Help/Ops/Dev）在 en 侧也拆分为
  异步域目录（本轮未做）。
- **范围与调用期解析**：
  - Tokens/Token：`Tokens/List.tsx`（`DIRECTORY_CAVEAT` 常量删除，改调用期 `t()`）、`Token/index.tsx`
    （NotATokenContractState/PriceHistoryChart/Card/AbiRiskScanCard/TokenPage 各自 `useLocale()`）、
    `Token/NftGrid.tsx`（tile/retry/burned 文案全部 key 化）。
  - Contracts 目录（`Contracts/List.tsx`，计划外补漏；`contractsList` 新域）：标题/筛选/来源说明/
    覆盖度 detail/空态/表头/徽章/分页全部 key 化。
  - Charts：`Charts/index.tsx` 的 PAGE/GAS/TX 不可用原因表与 LABEL_*/采样说明改调用期函数/`t()`；
    `services/chartStats.ts` 的 `gasCoverageLabel` / `txSamplingLabel` 改 `t()`（无百分比分支用独立 key，
    避免目录值首尾空白）；页面标题 `${chain} Charts`、`Chain ID: {id}` 与天数说明 `tPlural`。
  - Broadcast：`classifyBroadcastRejection` 调用期 `t()`；三段 `<strong>` 警示改 `richMessage`；
    access list / blob 计数用 `tPlural`（`{num}` 参数保留 `formatNumber`）。
  - Dev 控制台全套（Dev/*）：`devForm` 全部校验错误 key 化（调用方传本地化 label）；`NodeCard` 删除
    模块级 `UNKNOWN` 常量改调用期；`DevConsole` 分片失败用 `dev.load.failure` + `dev.section.*`；
    结果/确认/提示全部整句 key；`useDevAction` 用 `common.unknownError`。
  - Tools：`NO_CHAIN_REMEMBERED_NOTE` 改内部 `noChainRememberedNote()`（`buildToolCards` 调用期解析，
    测试改用本地英文常量以保留断言且不新增 react-refresh 警告）；卡片标题/描述/scopeNote 全部 key 化。
  - SQL：`SqlGateCard`/`SqlResults`/`SqlConsole` 自订阅；`rateLimitWaitSeconds` 的
    `Rate limited — {rateCopy} {retry}` 与 `Retry in {n}s.` 抽到共享 `adminConsole` 域
    （`AdminErrorNotice` 调用期解析），SQL/Ops 的 rateCopy/fallbackCopy 由调用方传入本地化值。
  - Signatures：`classifySignatureQuery` 五类引导语调用期 `t()`；`LookupSection` 与页面壳 key 化。
  - Ops：`formatStatusCounts` 对已知状态取本地化标签、未知状态保留原值，`none` 用 key；
    `ARTIFACT_COUNT_FIELDS`/`ARTIFACT_STATUS_KEYS` 改 key 表；`uninstallErrorText`、rescan 摘要
    （两个 `tPlural` 子短语作参数，避免 4 个组合句）、ArtifactCard/BackupCard/UninstallCard 的
    `<code>`/`<strong>` 片段用 `richMessage`；`ops.storage.idUnknownTitle` 以 `{pattern}` 参数保留
    字面 `{name}-{id}.db`；Ops 页面与各卡片/行组件各自 `useLocale()`。
  - Coverage/Legend：LEVELS 改 key 表（definitionKey/exampleKey），正文/标题 key 化。
  - Help 索引/主题页壳：`Help/index.tsx` 与 `HelpPage.tsx` 的标题、章节名、提示语、richMessage 指针
    全部 key 化（`help.*`）。**helpContent.ts 的数组内容（topic 标题/摘要/正文、KEYBOARD_SHORTCUTS、
    GLOSSARY、FAQ、HELP_INDEX_TITLE 常量等）按设计留待 W6 全文波次**——当前 zh 的 Help 索引页壳为中文，
    主题卡片/快捷键/术语/FAQ 仍英文；`metaDescribe` 仍引用 `HELP_SECTION_DESCRIPTION`。
- **英文逐字保持**：既有英文断言零删除；仅 `toolsPage.test.tsx` 的常量引用改为本地英文常量（文本不变）。
  `richMessage` 保留原 `<code>/<strong>` 结构与空格；`formatStatusCounts`/`classifySignatureQuery`/
  `uninstallErrorText` 等纯函数在默认 en 下输出与迁移前逐字一致；`coverageWord` 仍由 W1 词汇表提供。
- **测试与验证**：新增 `tests/unit/i18nW5Static.test.tsx`（5：纯函数 Ops/Signatures/Tools、CoverageLegend、
  Help、Tools、AdminErrorNotice live 切换）、`i18nW5MetadataPacks.test.tsx`（1）、
  `i18nLocaleLazy.test.ts`（2）；全量 `vitest --maxWorkers=4` 460 文件 / 6,191 通过 / 2 跳过；
  `pnpm typecheck`、`pnpm lint`（0 errors / 95 warnings）、`pnpm build` 通过。
  真实浏览器（Anvil 1.7.1 + 一次性 DuckDB，`ADMIN_TOKEN=` 空）冒烟：从 en 加载页经 Settings 首次切 zh-CN
  时观测到 zh-CN 模块请求且立即重译；zh 下 `/tools`、`/chain/31337/dev`、`/broadcast`、`/tokens`、
  `/contracts`、`/charts`、`/token/<EOA>`、`/signatures`、`/sql`（锁定卡）、`/ops`（仪表盘，含元数据包卡）、
  `/help`、`/about/coverage` 页头/正文为中文，en↔zh 即时切换并持久化；13 个页面 390px 无横向溢出；
  除 SQL 锁定探测预期的 403 网络日志外无 console/page 错误。
- **已知/留待**：`formatDayTick` 的 en-US 日期、`formatDateTime`/`formatRelativeTime`、`metaDescribe`、
  `helpContent.ts` 全文、`UsdValue` title 等仍为 W6；`en` 目录 gzip 单条已略超 §4.1 的 50 KB 阈值，
  记录在此待 W6 后统一评估。

### W6 动态文案与长文（2026-12-25）

- **目录**：新增 `time`（16）、`meta`（34）、`abiRisk`（12）、`backup`（33）；扩展 `errors`（+18：API/网络/
  回滚/钱包/panic/403 短指引）、`contractInteract`（+36：参数解析/编码错误、stateOverride 细节、read-all
  原因）、`home.watch.activityTitle`、`blocks.internalTxns.blockTxListUnusable`、
  `transactions.trace.abi.{custom,implementation}`、`txCards.opcode.frame.undefinedOpcode`。
  全目录 **2,799 key**（W6 新增 154）。
- **时间与数字**：`util/format.ts` 的 `formatDuration`/`formatRelativeTime`/`formatDateTime` 改
  `time.*` 与 locale 感知的日期/时长输出（en 输出逐字不变；zh 如 `刚刚`/`3 小时前`/`1 分 30 秒`/
  `2026年11月9日 14:03:05`）；`Charts/chartSvg.ts` 的 `formatDayTick`、`indexingRangeManager/eta.ts` 的
  `formatEtaDuration`（en 仍 `9s`/`2h 5m`）、`UsdValue` 的价格时间 title 同步；`src/index.tsx` 的
  watch 浏览器通知标题/正文改 `t()`（复用 `home.watch.match`）。
- **错误与校验**：`contractResult.ts`（`Unknown error occurred`）、`paramParsing.ts`（参数标签/必填/
  list/tuple/scalar/组合与 `describeCallError`/`describeRevertedCall`）、`castCommand.ts`/`viemScript.ts`/
  `guessedCalls.ts` 的 reason、`contractInteraction.ts` 的 ABI 缺失、`stateOverride.ts` 全部 details、
  `readAllGetters.ts` 失败原因、`adminGate.ts` 默认 403 短指引（Watchlist 改用整句 key）、`abiRiskScan.ts`
  flag label/detail（调用方改为渲染期解析，随 locale 重算）、`wallet.ts` 钱包错误、`txDecode.ts` 的
  Panic 描述（`RevertReasonCard` 改存 rawData、渲染期格式化以随 locale 重译）、`localBackup.ts` 全部
  restore 校验消息、`InternalTxnsSection.tsx` 的区块载荷错误、`traceAbi` 来源标签在 `CallTrace` 展示期
  翻译。所有纯函数在默认 en 下输出与迁移前逐字一致。
- **标题与分享 meta**：`util/metaDescribe.ts` 的标题/描述全部走 `meta.*`（`translateIn(locale, …)`，链名、
  哈希前缀与产品名 `My Block Explorer` 原样保留），`DocumentTitle` 继续在 `useLocale()` 变化时重算
  `document.title`/`og:title`/`og:description`；服务端 `og-meta.ts` 仍按决策 6 输出英文静态壳（默认
  `en`），`/help*` 的标题/摘要从本地化 Help 内容取。
- **Help 长文**：English 源保持 `views/Help/helpContent.ts` 的原样常量/数组（`HELP_TOPICS` 等导出不变）；
  类型抽取到 `src/i18n/help/types.ts`，zh-CN 长文放在 `src/i18n/help/zh-CN/{index,topicsA,topicsB,reference}.ts`
  （8 个 topic 的标题/摘要/正文/where/quotes/table、6 条快捷键、12 条术语、6 条 FAQ 与索引常量），由
  `locale.ts` 的 zh-CN 懒加载 chunk 一并载入（`help/store.ts` 缓存）；`getHelpContent(locale)`、
  `findHelpTopic(slug, locale)`、`relatedHelpTopics(slug, locale)` 供 Help 索引/主题页/标题使用，
  未加载时回退英文。helpContent 英文数据整体逐字保持，既有测试零改。
- **操作码描述**：`evmOpcodes.ts` 的英文描述表保持为源，新增 `src/i18n/opcodes/zh-CN.ts`
  （固定表 + PUSH/DUP/SWAP/LOG 参数化）经 zh-CN chunk 载入；`OpcodeFrameInspector.instructionTitle`
  用 `localizedOpcodeDescription` 展示中文提示与「未定义的操作码。」（en 仍为原表文本）。
- **体积与构建**：目录 JSON gzip en 54.2 KB / zh 59.4 KB / 合并 113.6 KB；zh-CN 仍只在切换时加载
  （`zh-CN-*.js` 206 KB / gzip 61.4 KB + 独立 help 25 KB / 11.3 KB + opcodes 3.6 KB / 1.8 KB）。
  en 目录随 W6 增至 54.2 KB（主要为 UI 域；Help 长文只在 zh chunk 中），后续如需继续压缩
  initial bundle 可按域拆分 en 异步目录。
- **测试与验证**：新增 `tests/unit/i18nW6Dynamic.test.tsx`（6：时间/ETA/日期与 UsdValue live 切换、
  错误/校验/stateOverride/API 指引/风险旗标/backup/opcode、标题与 og 元数据 live 切换）、
  `tests/unit/i18nW6Help.test.tsx`（4：zh 结构与英文对齐、Help 索引/主题页 live 切换、Help meta），
  `i18nCatalog.test.ts` 增加 Help 双语非空检查；`i18nW3Scan` 的 zh ETA 断言按新的本地化时长改为
  `~9 秒`（预期行为变化，其余英文断言零改）。全量 `vitest run --maxWorkers=4` **462 文件 / 6,202
  通过 / 2 跳过**；`pnpm typecheck`、`pnpm lint`（0 errors / 95 warnings）、`pnpm build` 通过。
  真实浏览器（Anvil 1.7.1 + 一次性 DuckDB 开发栈）冒烟：无 `be:locale` 时 `/help` 为英文；经 Settings
  切 zh-CN 后观测到 zh-CN catalog/help/opcodes 模块加载并立即重译（Help 索引/主题页中文、标题与
  `og:title`/`og:description` 中文、`<html lang="zh-CN">`）；深链 `/help/troubleshooting` 刷新保持中文、
  `/help/contracts` 中英即时切换；390px Help 主题页无横向溢出；zh 下 `/chain/31337/blocks` 显示
  `3 分钟前` 等中文相对时间、交易详情页标题为 `交易 0x… · Anvil` 且时间戳为中文日期格式；全程无
  console/page 错误。
- **已知/留待**：后端 SearchService 返回的建议行（`Latest block number:`/`Recent transactions:` 等）
  仍作为服务端数据原样显示；`formatUsd` 的 `$` 与 `formatFileSize` 的 SI 单位保持原格式；
  `en` 单目录 gzip 54.2 KB 仍略超 §4.1 的 50 KB 阈值（Help 长文不在 en 目录内）。
