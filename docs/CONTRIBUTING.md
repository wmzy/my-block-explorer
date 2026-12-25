# Contributing

A lightweight, local-first EVM block explorer: React 19 + Vite 8 frontend,
Hono + Node 26 backend, DuckDB storage. Two documents govern this repo:

- [AGENTS.md](../AGENTS.md) — the project knowledge base. Authoritative for
  structure, conventions, and per-feature behavior. Mine it before designing.
- [docs/README.md](./README.md) — the maintained docs index (installation,
  configuration, API, architecture, deployment, i18n).

## Prerequisites

- **Node.js 26+** (`engines.node >= 26`).
- **pnpm** — mandatory. npm cannot read pnpm's `node_modules` layout and crashes
  on it; every command below goes through `pnpm`.

## Setup

```bash
pnpm install
pnpm dev        # real API on :8201 + Vite on :3000 proxying /api
```

The app has three run modes (RPC-only / local backend / shared deployment) — see
[INSTALLATION.md](./INSTALLATION.md#three-ways-to-run-it).

### Dev topology warnings

- **Never run `pnpm dev` and `pnpm dev:server` together**, or two servers at
  all: both open the same DuckDB file, which allows a single writer. The second
  opener refuses the database and leaves the WAL untouched (`recoverWal` treats
  a lock conflict as a lock conflict, not corruption), but the first server
  keeps the lock.
- **Browser-smoke topology:** start one backend and one Vite dev server and let
  the page use the same-origin marker (dev injects it); never stack a second
  backend for the smoke.
- Backend edits hot-reload through `tsx watch` in `pnpm dev`; the API restarts
  (reopening DuckDB) while Vite keeps serving. Only `vite.config.ts` changes
  need a Vite restart.

## Commands

| Command                                                        | Purpose                                                         |
| -------------------------------------------------------------- | --------------------------------------------------------------- |
| `pnpm dev`                                                     | API on :8201 + Vite on :3000 proxying `/api` (one HTTP stack)   |
| `pnpm dev:server`                                              | Standalone API on :8201 (`tsx watch src/cli.ts`)                |
| `pnpm dev:web`                                                 | Vite alone on :3000 (proxying `/api` to :8201)                  |
| `pnpm mcp`                                                     | Run the MCP server from source over stdio                       |
| `pnpm build`                                                   | Build client (`dist/client`) + server (`dist/server`)           |
| `pnpm build:client` / `pnpm build:server` / `pnpm build:pages` | Build pieces; `build:pages` sets `VITE_BASE` for the Pages demo |
| `pnpm start`                                                   | Run the built API server (`node dist/server/cli.js`)            |
| `pnpm db:generate`                                             | Generate Drizzle migration files (applied at server boot)       |
| `pnpm test` / `pnpm test:unit` / `pnpm test:integration`       | Vitest (all / `tests/unit` / `tests/integration`)               |
| `pnpm test:browser`                                            | Playwright real-browser smoke (needs `pnpm build`)              |
| `pnpm lint` / `pnpm format` / `pnpm typecheck`                 | ESLint / Prettier / `tsc --noEmit`                              |

## Testing discipline

- Run the test files that cover your change, e.g.
  `pnpm vitest run tests/unit/<file>`. `pnpm vitest run --changed` scopes a run
  to changed files.
- Vitest is **transform-only**: green focused tests prove nothing about types.
  Every change must close with `pnpm typecheck`; type errors cluster at
  module/agent seams that no single focused test can see.
- Changes to `tests/`, `package.json` or `pnpm-lock.yaml` get one full
  `vitest run --maxWorkers=4` run (the `--changed` graph cannot see what a
  test-file or dependency change breaks).
- DuckDB is single-writer: db-backed tests that open real database files fight
  over `data/blockchain.db` under parallel forks (and leftover workers keep the
  lock after the suite ends). Mock `@/database/init` instead — partial
  `importOriginal` mock; see `tests/integration/api-routes.test.ts` for the
  pattern. `tests/setup.ts` defaults `DATABASE_URL` to a per-worker temp file.
- Browser verification matters: jsdom suites mock haze-ui and cannot catch
  dialog-control, route-caching or mounting-order bugs. Verify user-facing
  changes in a real browser at 1280px and 390px.

## Code conventions

Full list: AGENTS.md → Conventions / Invariants. The short version:

- TypeScript: `type` over `interface`; strict; **no `any`**, no `@ts-ignore`, no
  `console.log` (use `console.warn`/`console.error` or the pino logger);
  English-only comments.
- Path alias `@/` → `src/`. Modules imported by `vite.config.ts` itself
  (`middleware/cors-origins`, `util/sameOriginMarker`) must stay
  relative-importable and dependency-free — esbuild bundles that config without
  `@/` resolution, and the API is never bundled into it.
- React: function components; Linaria `css` + `cx()`; theme via `--haze-*`
  variables; **never alias named haze-ui imports** (`{ Button as B }` breaks
  `vite-plugin-haze-ui`'s scan); mount all four haze-ui scope classes
  (`lightTheme`, `spacing`, `typography`, `motion`); controlled haze-ui props
  take a `useControl` Control object (a plain value is only the initial value).
- Backend services follow the `*Service.ts` singleton pattern; frontend data
  hooks live in `src/services/*.ts` on the query layer (`src/util/useQuery.ts`).
- Frontend HTTP goes through `src/util/http.ts` (fetch-fun) with the discovered
  base — service paths **must start with `/api/`** (the base is origin-only; a
  missing prefix 404s forever).
- DuckDB/Drizzle: **no SERIAL** (DuckDB-incompatible) — use composite primary
  keys; naive datetime strings are UTC — parse via `toIsoTimestamp`
  (`src/util/dbTime.ts`), never bare `new Date(str)`; hand-written migrations
  need a meta snapshot or the next `db:generate` re-emits their diff; DuckDB
  rejects `ADD COLUMN NOT NULL` (go nullable + default). `0` is a value — test
  presence with `!= null`.
- i18n copy follows [I18N.md](./I18N.md): route pages call `useLocale()` so a
  language switch re-renders cached route elements.

The decisions behind these rules live in [adr/](./adr/README.md).

## Git discipline (shared tree)

This repo is frequently worked by multiple agents/people in parallel on one
working tree:

- Read-only git only: `status`, `diff`, `log`, `show`.
- **Never `git stash` / `checkout` / `restore` / `reset`** on the shared tree —
  they snapshot or roll back everyone's in-flight work. Baseline comparisons use
  read-only means (`git show HEAD:path`, `git diff`).

## Pull requests

A PR is ready when:

1. Focused tests for the changed behavior are green (see testing discipline).
2. `pnpm typecheck` and `pnpm lint` are clean.
3. User-facing changes were verified in a **real browser** (topology above), not
   just jsdom.
4. New routes/mounts follow [ADR-0008](./adr/0008-route-mounting-discipline.md)
   (integration-owned wiring; gate scoping).
5. Cross-cutting conventions discovered along the way are recorded in AGENTS.md
   — a one-line note in the relevant section beats a new doc.
