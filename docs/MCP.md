# MCP Server

The explorer ships a [Model Context Protocol](https://modelcontextprotocol.org)
server (`my-block-explorer-mcp`) that lets AI assistants — Claude Desktop,
Cursor, VS Code, agent harnesses — read chain data and the explorer's indexed
data through the same honesty contracts the web UI enforces.

## Architecture

The MCP server is a **separate process** from the backend, on purpose: the
backend owns the DuckDB single-writer lock, and a second in-process consumer
would fight over `data/blockchain.db`. It therefore has two data planes,
mirroring the explorer's data-separation architecture:

| Plane                                                                                            | Source            | Works backend-less?                   |
| ------------------------------------------------------------------------------------------------ | ----------------- | ------------------------------------- |
| Live chain data (blocks, transactions, balances, storage, read-only contract calls)              | direct RPC (viem) | yes — falls back to viem default RPCs |
| Persistent data (verified sources/ABIs, indexed events, discovered address transactions, search) | backend REST API  | no — tools explain how to start it    |

RPC URL precedence mirrors the browser: backend-stored user rpc-config →
user-registered custom chain → viem default. Both are fetched from the open REST
endpoints (`/api/rpc-configs`, `/api/chains/custom`) and cached ~60s.

## Running

```bash
# published package
npx my-block-explorer-mcp

# repo dev
pnpm mcp

# built bundle
node dist/server/mcp.js
```

Environment:

- `EXPLORER_API_URL` — backend REST origin (default `http://127.0.0.1:8201`)

The server speaks MCP over **stdio**. stdout is the protocol channel;
diagnostics go to stderr.

### Claude Desktop

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "block-explorer": {
      "command": "npx",
      "args": ["my-block-explorer-mcp"],
      "env": { "EXPLORER_API_URL": "http://127.0.0.1:8201" }
    }
  }
}
```

### Cursor / VS Code

`.cursor/mcp.json` (Cursor) or `.vscode/mcp.json` (VS Code, "servers" block):

```json
{
  "servers": {
    "block-explorer": {
      "command": "npx",
      "args": ["my-block-explorer-mcp"],
      "env": { "EXPLORER_API_URL": "http://127.0.0.1:8201" }
    }
  }
}
```

## Tools

| Tool                        | Plane      | Notes                                                                                                                                                                                                                                     |
| --------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `health`                    | REST       | backend version/flags                                                                                                                                                                                                                     |
| `list_chains`               | both       | popular built-ins + registered custom chains                                                                                                                                                                                              |
| `search`                    | REST       | address / hash / block / ENS / free text                                                                                                                                                                                                  |
| `get_block`                 | RPC        | by number, hash or tag; optional full transactions                                                                                                                                                                                        |
| `get_transaction`           | RPC        | transaction + receipt (receipt `null` while pending)                                                                                                                                                                                      |
| `get_address_overview`      | RPC        | balance (wei string), nonce, EOA / contract / EIP-7702 classification                                                                                                                                                                     |
| `get_contract`              | REST       | verified source, parsed ABI, proxy + creation info                                                                                                                                                                                        |
| `read_contract`             | RPC        | view/pure call with a human-readable signature; JSON args (ints as strings keep precision)                                                                                                                                                |
| `get_events`                | REST       | indexed ranges ONLY — empty results say so                                                                                                                                                                                                |
| `get_indexing_status`       | REST       | configured ranges + statistics, per-section degrade                                                                                                                                                                                       |
| `get_address_transactions`  | REST       | heuristic discovery; `coverage` travels verbatim                                                                                                                                                                                          |
| `get_storage_at`            | RPC        | one raw slot; decimal or hex slot forms                                                                                                                                                                                                   |
| `trace_transaction`         | RPC + REST | callTracer call tree in preorder (index/parentIndex), decoded args/returns/revert where the backend has a verified ABI (or proxy implementation ABI); `abiResolution` reports the lookup; raw input/output hex only with `includeRawData` |
| `get_transaction_logs`      | RPC + REST | receipt logs in node order; events decode to `eventName` + `args` only where the emitter's verified ABI is cached; pending tx → `coverage: "unavailable"`                                                                                 |
| `get_state_changes`         | RPC        | balance/nonce/code/storage diff via `prestateTracer` diffMode, falling back to `trace_replayTransaction` (`stateDiff`); accounts/storage changes as decimal/hex strings                                                                   |
| `find_failures`             | RPC        | failing frames of a transaction: callTracer alignment + last REVERT/INVALID `pc` (or last executed step for out-of-gas); degrades to callTracer-only (`coverage: "partial"`, `pc: null`) when opcode tracing is unavailable               |
| `get_internal_transactions` | RPC        | callTracer child frames in execution order; value-bearing only by default (`includeZeroValue: true` lists all)                                                                                                                            |
| `get_token_transfers`       | RPC        | bounded `eth_getLogs` window scan (≤ 5,000 blocks) of ERC-20/721/1155 Transfer logs; chunk shrinks on range caps; `coverage` live / sampled (limit) / partial (failed range)                                                              |
| `get_gas_oracle`            | RPC        | `eth_feeHistory` → safe / proposed / fast priority fees (lowest / middle / highest reward percentile, averaged) and next-block base fee; estimates only                                                                                   |
| `resolve_ens_name`          | RPC        | ENS forward resolution on Ethereum mainnet (chainId 1) only                                                                                                                                                                               |

All tools are **read-only** (`readOnlyHint`) — permanently: the mutating/admin
surface (labels, watch, SQL console, event-range writes, verification) and the
local dev-node controls deliberately stay on the web UI and never enter MCP (see
[ADR-0009](adr/0009-mcp-read-only-surface.md)). Backend rate-limit buckets apply
as for any REST client (e.g. search 30/min·10, address-transactions 10/min·3).

Every tool that takes an `address` input validates it with the same two-tier
check as the web UI (hex shape, then EIP-55 checksum for mixed-case input): a
wrong-checksum address fails fast with an `isError` result naming the
checksummed form to retry with (lowercase/all-caps input skips the checksum
tier, matching `getValidatedAddress` semantics).

## Honesty contracts carried into tool results

- **Integer quantities are decimal strings** (wei, raw RPC fields) — never JSON
  numbers, so precision survives every hop. An `args` entry that arrived as a
  JSON number outside the exact range (±2^53) is refused with that field's path
  and the decimal-string fix, rather than sent to the contract as a rounded
  value.
- **Address transaction lists are discoveries** — the history-`coverage` field
  (`complete` / `partial` / `none`, distinct from the UI coverage levels —
  [I18N.md → Terminology](./I18N.md#terminology)) and `reason` are relayed
  verbatim; only a finished genesis-anchored deep scan reports `complete`.
- **Events cover only configured ranges** — an empty `get_events` result carries
  a note that absence is not proof the contract never emitted events.
- **Tracing tools are node-capability dependent** — `trace_transaction`,
  `get_transaction_logs` (decode), `get_state_changes`, `find_failures` and
  `get_internal_transactions` call `debug_traceTransaction` /
  `trace_replayTransaction` on the user's RPC. Nodes without them return an
  explicit error (never a fabricated empty tree); `find_failures` reports
  `coverage: "partial"` with `pc: null` when only the callTracer works. Each
  result carries `coverage` and `source` (e.g.
  `rpc:debug_traceTransaction(callTracer)`).
- **Decoding is verified-ABI-only** — frame args/returns/reverts
  (`trace_transaction`) and log events (`get_transaction_logs`) decode only from
  the explorer backend's cached verified ABIs (plus proxy implementation ABIs
  for traces). `abiResolution` / `decodingErrors` / `undecodedLogs` say what was
  looked up and what stayed raw; no guessing.
- **Token transfer scans are windows, not history** — `get_token_transfers`
  scans at most 5,000 blocks per call; `coverage` is `live` (full window),
  `sampled` (limit reached — `resumeFromBlock` says where to resume) or
  `partial` (a range kept failing at the minimum chunk). Absence in a window is
  not proof there were no transfers.
- **Gas suggestions are estimates** — `get_gas_oracle` averages the
  `eth_feeHistory` reward percentiles of recent blocks and adds the next block's
  base fee; when the node returns no reward percentiles the priority fees are
  `null` (`rewardsAvailable: false`).
- **Backend-down is a state, not an error to hide** — REST tools return
  `isError` results telling the caller how to start the backend; RPC tools keep
  working (trace decoding degrades to selector-only with the error in
  `abiResolution.errors`).
