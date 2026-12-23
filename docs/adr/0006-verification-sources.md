# ADR-0006: Contract verification sources and immutable caching

- Status: Accepted
- Date: 2026-09-26

## Context

Contract verification must work across hundreds of chains with **no API keys**
(ADR-0003). Compiled artifacts are immutable — a verified source or a storage
layout never changes after deployment, so cached rows are valid forever, while
failures and misses need bounded retry TTLs. AGENTS.md → "Immutable Data Caching
Strategy" and the "Cache TTLs (persistent fetch caches)" note pin the shipped
numbers; the 2026-09-23/24 waves added manual and local-compile verification, and
the 2026-12-24 8.2 wave added artifact auto-verification (`verificationSource`
union: `sourcify | blockscan | manual | local-compile | artifact | unknown |
none`).

## Decision

- Resolution order: **DB cache → Sourcify → blockscan**. On a miss, the user can
  (a) file a **manual local-trust mark** (`POST …/verify/manual`) or (b)
  **compile-verify locally** (`POST …/verify/compile`: solc wasm from the
  official list.json, sha256-verified, bytecode match with auxdata-stripping
  tiers). Any match persists through `ContractSourceService` and clears the
  source cache.
- Manual marks: fresh marks (<1h) serve from the DB shortcut; stale marks
  re-probe Sourcify once — a remote `verified` supersedes the mark, a remote
  miss keeps it. EOAs never cache `unverified` (on-chain code is checked first).
- Build-artifact auto-verification (`ARTIFACT_DIRS`, 2026-12-24): the server scans
  Foundry `out/*.json` artifacts and Hardhat `build-info/*.json`, compiles them
  with the same official solc path, matches the compiled runtime bytecode
  against candidate deployments on chain 31337 plus user-configured chains
  (`exact` / `matches-metadata-only` tiers) and persists a match as
  `verificationSource: 'artifact'` through the same `ContractSourceService`
  path. Same grade as `local-compile`: an existing `sourcify`, `local-compile`
  or `artifact` verified row is never overwritten (`already-verified`);
  unmatched, skipped and failed artifacts are reported in the ops summary and
  never written. Entry point for tools that push verification instead:
  `POST /api/chains/:chainId/etherscan?module=contract&action=verifysourcecode`
  (plan 8.1).
- TTLs for persisted fetches: verified source 30d; verified-proxy 24h;
  unverified/partial 1h; creation-lookup failure 24h; storage-layout `NOT_FOUND`
  24h. Verified source and storage layout are immutable — no refresh once
  verified.

## Consequences

- No Etherscan/blockscan API keys anywhere; verification quality varies by chain
  and is always labeled (the `verificationSource` chip).
- Pasting an ABI ≠ verification: custom ABIs are browser-local only and the
  server-verified ABI always wins once present.
- New external verification sources must extend the union on both sides and
  declare where they sit in the supersession order.
