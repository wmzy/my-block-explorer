# ADR-0009: MCP is permanently read-only

- Status: Accepted
- Date: 2026-12-24

## Context

`my-block-explorer-mcp` is a separate process (no DuckDB handle) that exposes
the explorer to AI assistants over stdio: REST for persistent data, its own viem
clients for live chain reads (`src/mcp/rpc.ts`, `src/mcp/rest.ts`). The
2026-12-23 improvement-plan decision record (decision 4) fixed the tool surface
policy when planning the MCP expansion: read-only is a long-term rule, not a
first-version limitation. The write path already has a separate gate for
browsers (admin token tiers, CSRF rejection — AGENTS.md invariant 7) that an MCP
stdio client is not part of.

## Decision

- **Every MCP tool is read-only** (`readOnlyHint: true`). The only side effect
  is code that is already read-only on chain: `eth_call`-class calls and
  `debug_trace*` reads.
- **Write classes never enter MCP**: labels, watch subscriptions, event-range
  writes, SQL console, ops/uninstall, verification writes, backups, and the
  local dev-node controls (`anvil_*` / `hardhat_*` / `evm_*` mutations) stay on
  the web UI, behind their existing admin gates. A future request to add one is
  a superseding ADR, not a tool addition.
- New tools carry the honesty contract: `coverage`
  (`live | cached-immutable | discovered | sampled | partial | unavailable`), a
  `source` naming the plane (e.g. `rpc:debug_traceTransaction(callTracer)`),
  decimal-string integers, and explicit errors for unsupported RPC methods or a
  down backend.

## Consequences

- The protocol test `tests/unit/mcpServer.test.ts` asserts `readOnlyHint` on
  every exposed tool; adding tools keeps that list and the check in sync.
- Automation that wants to change state points at the web UI (and its admin
  token) instead of expecting an MCP write tool.
- `docs/MCP.md` states the rule and the honesty contracts carried by tool
  results; the tool table is the contract for clients.
