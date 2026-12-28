# Security model

The explorer is a self-hosted, single-user tool
([ADR-0003](./adr/0003-lightweight-local-positioning.md)). Its trust model is
**one person on a loopback bind**: by default the API listens on `127.0.0.1`,
nothing needs a token, and that zero-config experience is intended. This page is
the one description of what guards every request, what the admin token gates,
and what has to change the moment the API is reachable by anything other than
your own browser. Deployment recipes (Docker, static hosting, reverse proxy) are
in [DEPLOYMENT.md](./DEPLOYMENT.md); per-route notes are in [API.md](./API.md).

## Request guards (always on)

Installed for every route before any handler runs — the host guard, CORS and the
cross-site write rejection in `src/api-app.ts`, the security headers on the root
server in `src/server.ts`:

| Guard                      | Source                                | Behavior                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Host guard                 | `src/middleware/host-check.ts`        | The `Host` header must be loopback (`localhost`, `127.0.0.0/8`, `::1`), the non-loopback value of `HOST` when one is set, or a name listed in `ALLOWED_HOSTS` (comma-separated hostnames/IPs, with or without a port; `*` allows any). Anything else → `403 forbidden_host`. A request without a `Host` header passes.                                                                                 |
| CORS allowlist             | `src/middleware/cors-origins.ts`      | Requests without an `Origin` header (same-origin fetches, curl) get no CORS headers. Loopback origins are always allowed, any port; every other origin must be listed in `CORS_ALLOWED_ORIGINS` or `FRONTEND_URL`. `*` is never returned. The Vite dev server applies the same shared allowlist to its own CORS config, so dev and production agree.                                                   |
| Cross-site write rejection | `src/middleware/cross-site-writes.ts` | `GET`/`HEAD`/`OPTIONS` pass. Any other method with an `Origin` the CORS policy does not allow → `403 cross_site_write_rejected`; with no `Origin`, `Sec-Fetch-Site: cross-site` gets the same 403. Non-browser clients (curl, the MCP server) send neither header and pass. CORS alone only hides the _response_ — this guard is what stops a drive-by page from writing to a tokenless local backend. |
| Rate limits                | `src/middleware/rate-limit.ts`        | Per-endpoint token buckets keyed by remote IP; every bucket is listed in [API.md](./API.md#rate-limiting--startup-security-checks). A loopback bind runs in the `local` posture with 10× requests/minute and burst; other binds use the listed numbers. `RATE_LIMIT_DISABLED=1` turns them off (load tests).                                                                                           |
| Body limit                 | `src/api-app.ts`                      | Bodies over 8 MiB → `413 payload_too_large`.                                                                                                                                                                                                                                                                                                                                                           |
| Security headers           | `SECURE_HEADERS` in `src/server.ts`   | `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, a strict referrer policy and an empty permissions policy. `overwrite: false` keeps headers a route sets itself (the token-logo endpoint's `default-src 'none'`).                                                                                                                                                 |

## Admin token: two tiers

Both tiers read the `x-admin-token` header and compare it with the server's
`ADMIN_TOKEN` as sha256 digests via `timingSafeEqual`
(`src/middleware/admin-token.ts`). There is no default token.

| Tier        | Middleware                      | With `ADMIN_TOKEN` unset                                                             | On a wrong token             |
| ----------- | ------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------- |
| Opt-in      | `requireAdminTokenIfConfigured` | the request passes — zero-config local use                                           | `403` "Invalid admin token." |
| Fail-closed | `requireAdminToken`             | `403` "Admin operations are disabled. Set ADMIN_TOKEN on the server to enable them." | `403` "Invalid admin token." |

In the browser the token is entered in the ⚙️ RPC settings modal ("Admin token
(stored in this browser)"), kept in localStorage (`src/util/adminAuth.ts`) and
attached to every request by the HTTP layer (`src/util/http.ts`). The MCP server
never sends one — its tools are read-only ([MCP.md](./MCP.md)).

### Fail-closed routes (`requireAdminToken`)

| Routes                                                       | Why                                                                    |
| ------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `POST /api/sql/query`, `GET /api/sql/tables`                 | the SQL console — arbitrary read-only SQL over the DuckDB file         |
| `POST /api/ops/uninstall/preview`, `POST /api/ops/uninstall` | enumerates / erases every piece of server data                         |
| `POST /debug/db/query`                                       | mounted only with `ENABLE_DEBUG_API=1`; arbitrary SQL including writes |

### Opt-in routes (`requireAdminTokenIfConfigured`)

Everything below enforces the token only once `ADMIN_TOKEN` is set. Three of
them are reads (`GET /api/labels`, `GET /api/labels/export`,
`GET /api/ops/summary`) — they are gated like writes because they expose the
user's labels and the server's storage/job state.

| Area                          | Routes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event ranges                  | `POST /api/chains/:chainId/contracts/:address/events/ranges`, `POST /api/chains/:chainId/contracts/:address/events/ranges/quick`, `PATCH /api/chains/:chainId/contracts/:address/events/ranges/:rangeId`, `DELETE /api/chains/:chainId/contracts/:address/events/ranges/:rangeId`, `POST /api/chains/:chainId/contracts/:address/events/ranges/:rangeId/start`, `POST /api/chains/:chainId/contracts/:address/events/ranges/:rangeId/pause`, `POST /api/chains/:chainId/contracts/:address/events/ranges/:rangeId/resume` |
| Address deep scans            | `POST /api/chains/:chainId/addresses/:address/scan`, `POST /api/chains/:chainId/addresses/:address/scan/pause`, `POST /api/chains/:chainId/addresses/:address/scan/resume`, `POST /api/chains/:chainId/addresses/:address/scan/catchup`, `DELETE /api/chains/:chainId/addresses/:address/scan`                                                                                                                                                                                                                            |
| Labels                        | `GET /api/labels`, `GET /api/labels/export`, `POST /api/labels/import`, `PUT /api/chains/:chainId/labels/:address`, `DELETE /api/chains/:chainId/labels/:address`                                                                                                                                                                                                                                                                                                                                                         |
| Watch subscriptions           | `PUT /api/chains/:chainId/watch/:address`, `DELETE /api/chains/:chainId/watch/:address`                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| RPC overrides                 | `POST /api/rpc-configs`, `DELETE /api/rpc-configs/:chainId`                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Address-history index sources | `POST /api/index-sources`, `DELETE /api/index-sources/:chainId`                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Custom chains and cached data | `POST /api/chains/custom`, `DELETE /api/chains/custom/:chainId`, `DELETE /api/chains/:chainId/cached-data`                                                                                                                                                                                                                                                                                                                                                                                                                |
| Contract verification         | `POST /api/chains/:chainId/contracts/:address/verify`, `POST /api/chains/:chainId/contracts/:address/verify/manual`, `DELETE /api/chains/:chainId/contracts/:address/verify/manual`, `POST /api/chains/:chainId/contracts/:address/verify/compile`, `POST /api/chains/:chainId/etherscan` (the `verifysourcecode` action)                                                                                                                                                                                                 |
| Cache clears and IDE links    | `POST /api/chains/:chainId/contracts/:address/clear-cache`, `POST /api/chains/:chainId/contracts/:address/open-in-ide`, `DELETE /api/chains/:chainId/contracts/:address/storage-layout/cache`                                                                                                                                                                                                                                                                                                                             |
| Metadata packs                | `POST /api/metadata-packs/:packId/install`, `DELETE /api/metadata-packs/:packId`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Ops dashboard                 | `GET /api/ops/summary`, `POST /api/ops/artifacts/rescan`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

The Etherscan-compatible endpoint is the one gate that is not a middleware:
`forge`'s `blockscout` and `custom` verifiers do not send an `apikey` field, so
the handler accepts the token either as that field or as the `x-admin-token`
header and answers a rejection inside the Etherscan envelope (`Invalid API Key`)
instead of with a 403.

Every other route is open: all remaining reads, plus the contract `read` /
`simulate` / `estimate-gas` calls, which reach the chain but never write to
DuckDB.

## Startup posture (`src/startupChecks.ts`)

Evaluated before `listen`:

- A **non-loopback `HOST`** without `ADMIN_TOKEN` starts and logs a loud
  multi-line warning that lists the write endpoints now reachable without a
  token.
- A non-loopback `HOST` with `ENABLE_DEBUG_API=1` **refuses to start** unless
  `ALLOW_INSECURE_START=1` accepts the risk (the warning still fires).
- The rate-limit posture becomes `exposed` (the listed budgets) instead of
  `local` (10× budgets) — `setRateLimitPosture` in `src/server.ts`.

## URL redaction

`GET /api/rpc-configs`, `GET /api/index-sources` and `GET /api/chains/custom`
are open, but endpoint URLs — which often embed provider API keys — are returned
in full only to (a) requests whose `Origin` the CORS policy allows or (b)
`Origin`-less requests arriving over a loopback socket (`curl` on the same
machine). Everyone else gets scheme + host plus `urlRedacted: true` on each
entry, so clients can tell.

## Hardening a reachable deployment

In this order — the deployment-side detail for each is in
[DEPLOYMENT.md](./DEPLOYMENT.md#reachable-by-others):

1. `ADMIN_TOKEN` — a long random string; both tiers start enforcing.
2. `ALLOWED_HOSTS` — every hostname or IP visitors will type; the host guard
   answers everything else with `403 forbidden_host`. `*` disables the guard; do
   not use it on a shared network.
3. `CORS_ALLOWED_ORIGINS` / `FRONTEND_URL` — only the origin the page is served
   from.
4. Leave `ENABLE_DEBUG_API` unset on anything others can reach.
5. Prefer an authenticating reverse proxy in front of the API: the token gates
   writes and a few reads, but every other read stays open to whoever can reach
   the port.

## Reporting a vulnerability

See [SECURITY.md in `.github/`](../.github/SECURITY.md).
