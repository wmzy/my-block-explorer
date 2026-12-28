# Project docs

The code is the source of truth; these files explain it. The root
[README](../README.md) is the package-shipped overview and quickstart (and holds
the environment-variable table).

## Using the explorer

- [INSTALLATION.md](./INSTALLATION.md) — the three run modes, install from
  source or npm, Foundry/Hardhat verification, artifact auto-verification, data
  management, uninstall, service setup
- [FEATURES.md](./FEATURES.md) — every feature with its limits and honesty
  contracts (the README carries the one-line summaries)
- [CONFIG.md](./CONFIG.md) — configuration file map, chain registry, DB-backed
  configuration (RPC overrides, address-history index sources, metadata packs),
  browser-side state, cache TTLs
- [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) — symptom-first fixes. The in-app
  `/help` explains how to use the explorer; `docs/` explains how it is built and
  how to repair it

## Operating it

- [DEPLOYMENT.md](./DEPLOYMENT.md) — deployment topologies (local production,
  Docker, static hosting, reverse proxy) and PWA behavior
- [SECURITY.md](./SECURITY.md) — the trust model: request guards, both admin
  tiers with their exact route lists, startup checks, hardening checklist
- [API.md](./API.md) — HTTP API reference, one heading per route (route modules
  are the source of truth)
- [MCP.md](./MCP.md) — the MCP server: running it, client configs, read-only
  tool surface, honesty contracts

## Working on it

- [CONTRIBUTING.md](./CONTRIBUTING.md) — setup, the complete command table,
  testing discipline, code and git conventions, commit messages, releases
- [ARCHITECTURE.md](./ARCHITECTURE.md) — routing, chain model, search dispatch,
  RPC settings, auto-discovery, backend jobs and behavior
- [I18N.md](./I18N.md) — locale model, catalog architecture, conventions,
  terminology, coverage vocabulary and honesty wording
- [AGENTS.md](../AGENTS.md) — the project knowledge base for people and coding
  agents; `src/util`, `src/services`, `src/database` and `src/components/events`
  carry focused per-directory notes in their own `AGENTS.md`
- [adr/](./adr/) — architecture decision records (the durable _why_ behind the
  conventions); [adr/README.md](./adr/README.md) is the index

Documentation that states facts about the code is pinned by
`tests/unit/docsTruth.test.ts` (route lists, admin tiers, rate-limit buckets,
MCP tools, the environment-variable table, internal links); CI runs
`pnpm format:check` over the Markdown.
