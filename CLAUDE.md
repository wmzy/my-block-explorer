# CLAUDE.md

The project guide lives in [AGENTS.md](./AGENTS.md) — conventions, architecture
facts, commands and the invariants that have caused real incidents. It is
shared by every coding agent; do not maintain a second copy here.

Quick facts:

- Package manager: **pnpm** (npm breaks on this repo's node_modules layout).
- Typecheck with `pnpm typecheck`; vitest is transform-only.
- Run only change-related tests: `./node_modules/.bin/vitest run --changed`.
- The default runtime is ONE process on ONE origin: `pnpm start` serves the SPA
  and the API on `http://localhost:8201`.
- DuckDB is single-writer: never point two server processes at
  `data/blockchain.db`.

Decisions: [docs/adr](./docs/adr/README.md). History:
[docs/archive/wave-log.md](./docs/archive/wave-log.md).
