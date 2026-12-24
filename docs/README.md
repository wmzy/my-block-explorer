# Project docs

Lean, maintained set — the code stays the source of truth; these files explain
it:

- [README](../README.md) — top-level: positioning, features, security model,
  verified behavior notes. Start here.
- [INSTALLATION.md](./INSTALLATION.md) — install from source, the three run
  modes, troubleshooting
- [CONFIG.md](./CONFIG.md) — everything actually configurable (env vars, config
  files, RPC overrides)
- [API.md](./API.md) — API reference (route files are the source of truth)
- [MCP.md](./MCP.md) — the MCP server: running it, client configs, tool surface
- [ARCHITECTURE.md](./ARCHITECTURE.md) — the system as shipped (routing, chain
  switching, search dispatch, same-origin/discovery), with the design-era
  document archived
- [DEPLOYMENT.md](./DEPLOYMENT.md) — real deployment shapes + security warnings
- [CONTRIBUTING.md](./CONTRIBUTING.md) — setup, commands, testing discipline,
  conventions for contributors
- [improvement-plan-zh.md](./improvement-plan-zh.md)
  — 改进计划（中文，是计划而非已发布行为）：竞品对比得出的待办项、优先级、验收标准
- [i18n-design-zh.md](./i18n-design-zh.md) —
  i18n 方案（中文，zh-CN）：架构选型、目录与 API、测试改造设计、迁移波次、术语表与诚实度词汇

[adr/](./adr/) — architecture decision records (the durable _why_ behind the
conventions CONTRIBUTING states as rules); [adr/README.md](./adr/README.md) is
the index.

[archive/](./archive/) — historical design records and work logs, kept for
background only; they do not describe current behavior.
