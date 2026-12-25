# Project docs

The code is the source of truth; these files explain it. The root
[README](../README.md) is the package-shipped overview and quickstart.

- [README.md](../README.md) — positioning, features, tech stack, quick start,
  ports/discovery, data layout, environment variables, security model, backend
  behavior
- [INSTALLATION.md](./INSTALLATION.md) — the three run modes, install from
  source or npm, Foundry/Hardhat verification, artifact auto-verification, data
  management, uninstall, service setup
- [CONFIG.md](./CONFIG.md) — configuration file map, chain registry, DB-backed
  configuration (RPC overrides, address-history index sources, metadata packs),
  browser-side state, cache TTLs
- [ARCHITECTURE.md](./ARCHITECTURE.md) — routing, chain model, search dispatch,
  RPC settings, auto-discovery, backend jobs and storage
- [API.md](./API.md) — HTTP API reference (route modules are the source of
  truth)

- [MCP.md](./MCP.md) — the MCP server: running it, client configs, read-only
  tool surface, honesty contracts
- [DEPLOYMENT.md](./DEPLOYMENT.md) — deployment shapes, Docker, security model,
  reverse proxy, PWA behavior
- [CONTRIBUTING.md](./CONTRIBUTING.md) — setup, commands, testing discipline,
  code and git conventions
- [I18N.md](./I18N.md) — locale model, catalog architecture, conventions,
  coverage vocabulary and honesty wording
- [adr/](./adr/) — architecture decision records (the durable _why_ behind the
  conventions); [adr/README.md](./adr/README.md) is the index
