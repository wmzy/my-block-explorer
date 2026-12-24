# ADR-0011: Typed message catalogs for zh-CN (i18n)

Status: Accepted Date: 2026-12-24

## Context

- The frontend had no i18n infrastructure (`i18n`, `react-intl`, `lingui` zero
  hits); copy was inline in ~150 `src/views` + `src/components` files and pinned
  by tests (`getByText` 643 calls).
- Decision 6 of [`../improvement-plan-zh.md`](../improvement-plan-zh.md) §13:
  zh-CN first, design first — the design is
  [`../i18n-design-zh.md`](../i18n-design-zh.md).
- haze-ui 1.30 ships `LocaleProvider` / `useStrings` / bundled `zhCN` strings
  for its own components (dialogs, toasts, selects, pagination) — unused until
  now.
- Constraints: lightweight local tool (ADR-0003) — no macro toolchain on Vite 8
  (rolldown) + Linaria and no extra runtime dependency for two locales; tests
  render views directly without providers and assert English copy; browser
  preferences go through `themePreference`-style modules +
  `STORAGE_KEY_MANIFEST`.

## Decision

- **In-house typed catalog** under `src/i18n`: `catalog/en` is the source of
  truth (keys and placeholder params derived from it); `catalog/zh-CN` is typed
  `Record<MessageKey, string>` (missing key = compile error; extra key /
  placeholder drift = catalog test).
- **Runtime**: `t(key, params)` / `translate` with `{name}` placeholders,
  `tPlural` + `pluralKey` (`Intl.PluralRules`), module-level locale so `t()`
  works **without a React provider**; `getLocale` / `setLocale` /
  `subscribeLocale` / `syncLocaleFromStorage` / `useLocale`
  (`useSyncExternalStore`). The app root calls `useLocale()` (fresh element tree
  → every `t()` descendant re-renders, state preserved) and wraps the tree in
  haze-ui `LocaleProvider locale={locale}`.
- **Persistence**: `be:locale` in `STORAGE_KEY_MANIFEST`
  (`includeInBackup: true`, additive `browser.locale` field in backup v4). An
  explicit choice persists; first visit auto-detects a first preferred language
  starting with `zh` → `zh-CN`, else `en`. `initLocale()` runs before first
  render and sets `<html lang>`.
- **Default locale `en`; the English catalog keeps pre-extraction wording
  verbatim** so existing English test assertions remain the pinned source of
  truth. zh-CN spot-check tests + catalog completeness tests are added per wave.
- `DocumentTitle` threads the locale into `deriveDocumentTitle` /
  `deriveMetaDescription` (reserved `_locale` until the meta catalog lands in
  W6).

## Consequences

- No dependency, no build-plugin risk; strong typing for keys and params.
- The app root calls `useLocale()` (outer shell + haze-ui `LocaleProvider`), but
  `@native-router/react`'s `<View />` returns the cached route element — route
  pages do **not** re-render from the root subscription alone. Convention: any
  component that renders localized copy and is not guaranteed to be re-rendered
  by a subscribed parent calls `useLocale()` (e.g. `NavLinks`; each route page
  subscribes once in its extraction wave), and so must `React.memo` components.
- Static HTML shell / server `og-meta` injection, protocol outputs (Etherscan
  endpoint, cast/viem scripts, CSV headers) and third-party catalog descriptions
  stay English; dynamic `document.title` / `og:*` become locale-aware in W6.
- Backup v4 stays compatible: files without `browser.locale` parse as `null`.
