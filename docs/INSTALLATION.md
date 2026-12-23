# Local backend installation

The explorer is split into a static frontend and a local API server. The
frontend works without any install (RPC-only features), but search, contract
caches, and event indexing need the backend.

## Three ways to run it

The same frontend supports three run modes — pick one per visit, nothing is
locked in. The first backend-less visit also shows a dismissible "Three ways to
run this explorer" guide at the entry route; this section is the long form of
it.

### 1. RPC-only — no backend

Open the frontend and browse. Blocks, transactions, address balances, gas and
the daily charts are read straight from the chain's RPC endpoints in your
browser, and call traces render wherever the node serves
`debug_traceTransaction`. Nothing to install, nothing stored.

What stays gated without a backend (it lives in DuckDB behind the API): event
indexing, address labels, the verified-contracts directory, the signature cache,
storage layouts, and search suggestions. A backend-less session keeps a
dismissible **Backend not found** banner whose _Open setup_ panel carries the
`npx` command, a manual backend URL field, and a retry that keeps re-probing —
the RPC-backed pages keep working around it either way.

### 2. Local backend — full feature set

```bash
npx my-block-explorer --port 8201
```

The command serves **the frontend and the API from one origin**: open
`http://localhost:8201/` and everything is connected with no configuration (no
port scan, no CORS pairing). Static-hosting topologies still work — there the
page discovers a local backend on `localhost:8201-8205` or is given a URL, and
the backend must allow the page's origin. Data lands in ONE DuckDB file under
`data/` (`data/blockchain.db`). This unlocks everything mode 1 gates off: event
indexing, labels, contract verification and the cached-contracts directory, the
signature cache, storage layouts.

### 3. Shared deployment — one backend, many browsers

Run the API where others can reach it; the full model is in
[DEPLOYMENT.md](./DEPLOYMENT.md). The knobs that matter:

- **`ADMIN_TOKEN` (two tiers)** — the SQL console
  (`POST /api/sql/query`, `GET /api/sql/tables`) always requires it and
  403s even when unset (fail-closed); the core-workflow writes (event ranges,
  labels, RPC configs, contract/storage cache clears) enforce it only once it is
  set, so a zero-config local session stays frictionless. Each browser stores
  its token in localStorage and sends it as `x-admin-token` (fill it in the ⚙️
  RPC modal).
- **`CORS_ALLOWED_ORIGINS` / `FRONTEND_URL`** — the cross-origin allowlist for
  hosting the frontend elsewhere; loopback origins are always allowed.
- **`HOST`** — binding a non-loopback interface without `ADMIN_TOKEN` logs a
  loud startup warning; `ENABLE_DEBUG_API=1` on a non-loopback host refuses to
  start (the debug API stays unmounted unless explicitly opted in;
  `ALLOW_INSECURE_START=1` accepts the risk with the warning still firing).
- **Docker** — `docker build --target api .` (Node 26 API on :8201) or
  `--target web` (nginx serving the SPA); `compose.yaml` wires both with the
  `./data` volume (`:Z` relabels it for SELinux hosts).

## Run without cloning: the npm package

The backend CLI is published on npm as
[`my-block-explorer`](https://www.npmjs.com/package/my-block-explorer) — check
the npm page for the current version. The fastest start is:

```bash
npx my-block-explorer --port 8201     # or: pnpm dlx my-block-explorer --port 8201
```

This is also what the frontend's setup screen suggests when it can't find a
backend. The package ships the prebuilt server CLI (`dist/server/cli.js`), the
built SPA (`dist/client`), this README and the license.

> **Version alignment warning.** The hosted demo frontend (GitHub Pages) is
> built from this repository's latest code, while `npx` pulls the last published
> npm version; release automation keeps `package.json` in sync with the latest
> tag, but the two artifacts can still be published at different times. If a
> hosted frontend disagrees with your `npx`-started backend, **build both from
> the same source** (clone this repo, `pnpm build`, `pnpm start`) instead of
> debugging the mismatch.

## Requirements

- Node.js **26+** (`engines` field in `package.json`; the server build targets `node26`)
- **pnpm** — the repo's node_modules layout breaks npm's arborist; use pnpm for
  every command below
- Free disk for DuckDB files if you index events

## Install and run from source

```bash
git clone https://github.com/wmzy/my-block-explorer.git
cd my-block-explorer

pnpm install

# Development — the real API on :8201 first, then Vite on :3000 proxying /api:
pnpm dev

# Or run the API standalone (:8201):
pnpm dev:server

# Production:
pnpm build            # dist/client + dist/server
pnpm start            # node dist/server/cli.js → API on :8201
```

The build also produces a `my-block-explorer` CLI (`bin` in `package.json`) from
`dist/server/cli.js`; `--help` lists options (`--port`, `--no-open`,
`--version`).

## Configuration

No configuration is required to start. The environment variables actually read
by the code:

| Variable                     | Default                             | Effect                                                                                                                                                                                                                                                                                                                  |
| ---------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                       | `8201` (server) / `3000` (vite dev) | Listen port                                                                                                                                                                                                                                                                                                             |
| `DATABASE_URL`               | `duckdb://data/blockchain.db`       | Main DuckDB file                                                                                                                                                                                                                                                                                                        |
| `ADMIN_TOKEN`                | unset                               | When set, enforces the `x-admin-token` header on the core-workflow writes (event ranges, RPC configs, contract/storage-layout cache clears). Unset: those writes pass through, while the SQL console (`/api/sql/*`) still 403s (fail-closed). Two-tier details in [DEPLOYMENT.md](./DEPLOYMENT.md). |
| `ENABLE_DEBUG_API`           | unset                               | `1` mounts `POST /debug/db/query` (raw SQL) — never enable on a reachable host                                                                                                                                                                                                                                          |
| `LOG_LEVEL`                  | `info`                              | pino log level                                                                                                                                                                                                                                                                                                          |
| `HTTP_PROXY` / `HTTPS_PROXY` | unset                               | Proxy for outbound RPC calls                                                                                                                                                                                                                                                                                            |
| `FRONTEND_URL`               | Pages demo URL                      | URL the CLI opens with `--open`                                                                                                                                                                                                                                                                                         |

Things that are **not** env-configured: RPC endpoints (viem chain defaults, plus
per-chain overrides stored via the admin-gated `/api/rpc-configs`), chain list
(all of `viem/chains`), and ports for discovery (fixed `localhost:8201-8205`
scan).

## Verify it works

```bash
curl http://localhost:8201/api/health
# { "status": "ok", "adminTokenConfigured": false, "debugApiEnabled": false, "version": "...", "timestamp": "..." }
```

Then open the frontend: `http://localhost:8201` for the one-origin server,
`http://localhost:3000` in dev (Vite proxies `/api` to the server and injects
the same-origin marker, so nothing is scanned). A static-hosted page is the
exception: it auto-discovers a local backend or asks for the URL once.

## Verifying from Foundry and Hardhat

Contracts verified through the Etherscan-compatible API
(`http://localhost:8201/api/chains/<chainId>/etherscan`) land in the same cache
as the in-page compile verification: the contract page shows the source, ABI and
"Local compile — bytecode matched". Replace `31337` / `localhost` with your chain
id and host.

Foundry (`forge` 1.7 verified). With `ADMIN_TOKEN` unset, `--verifier blockscout`
works without a key — note the trailing `?`:

```bash
forge verify-contract --verifier blockscout \
  --verifier-url 'http://localhost:8201/api/chains/31337/etherscan?' \
  --constructor-args $(cast abi-encode "constructor(address)" $OWNER) \
  --rpc-url http://127.0.0.1:8545 $ADDRESS src/Counter.sol:Counter --watch
```

`forge script --broadcast --verify` reads `foundry.toml`:

```toml
[etherscan]
31337 = { key = "any", url = "http://localhost:8201/api/chains/31337/etherscan?" }
```

When `ADMIN_TOKEN` is set, put it in `key` and pass `--verifier etherscan
--verifier-url 'http://localhost:8201/api/chains/31337/etherscan?'` to
`forge verify-contract` (the `blockscout` and `custom` verifiers do not send
`apikey` in forge 1.7, so a configured token rejects them with
`Invalid API Key`).

Hardhat (`hardhat` 2.22 + `@nomicfoundation/hardhat-verify` 2.0 verified):

```js
etherscan: {
  apiKey: { localhost: process.env.ADMIN_TOKEN ?? 'any' },
  customChains: [{
    network: 'localhost',
    chainId: 31337,
    urls: {
      apiURL: 'http://localhost:8201/api/chains/31337/etherscan',
      browserURL: 'http://localhost:3000/chain/31337',
    },
  }],
},
```

Then `npx hardhat verify --network localhost <address> [constructor args…]`.

Every outcome is HTTP 200 with the Etherscan envelope `{ status, message, result }`;
an invalid or unsupported compiler version answers `status: "0"` with the reason
instead of a 500. Vyper (`codeformat=vyper-json`) is honestly unsupported. The
`apikey` field is still required by hardhat's config for a custom chain — any
value works while `ADMIN_TOKEN` is unset.

## Auto-verifying local build artifacts

Set `ARTIFACT_DIRS` to comma-separated Foundry `out/` and/or Hardhat
`artifacts/build-info` directories. On startup (non-blocking) and on the Ops
page's Rescan button (`POST /api/ops/artifacts/rescan`) the server compiles each
artifact with the local solc path, matches the runtime bytecode against
deployments on chain 31337 plus any chain configured in the explorer, and
persists a match as `verificationSource: 'artifact'` — the contract page shows
"Build artifact — bytecode matched". Unmatched or failed artifacts are reported
on the Ops page (with the reason) and never written.

```bash
ARTIFACT_DIRS=./out,./artifacts/build-info pnpm start
```

Foundry artifacts need `foundry.toml` at (or up to four levels above) the
artifact dir, with every metadata source resolvable from the project (`src/`,
`lib/` remappings, or `remappings.txt`); Hardhat build-info files carry their
sources inline. On-chain discovery scans the last 500 blocks of chains up to
block 10,000 and Foundry `broadcast/` files for every chain; anything older is
better verified through the Etherscan-compatible endpoint above. The in-page
compile panel also accepts a Foundry `out/<Contract>.json` plus the project
directory directly (no hand-built Standard JSON).

## Data management

- `data/blockchain.db` — the single main DB (contract sources, labels,
  indexed events, RPC configs; per-chain rows keyed by composite chain ids)
- `data/chains/` — legacy directory from the removed per-chain DB subsystem;
  nothing writes here anymore, old files are safe to delete

Backup = stop the server and copy the files (DuckDB is single-writer; a hot copy
of a database being written to is not safe). Inspect data with the in-app SQL
console (`/sql`) or the DuckDB CLI — these are DuckDB files, **not** SQLite.

## Uninstall

```bash
npx my-block-explorer uninstall
```

The command enumerates everything the backend wrote under the **current working
directory** (data is cwd-relative — the summary prints the absolute path it
scanned): the main DuckDB file, the legacy `data/chains/` directory, the solc
compiler cache, plus the open-in-IDE scratch dir in the OS temp dir. It shows sizes and
asks before deleting anything — only `y`/`yes` deletes; any other answer (or a
piped/non-interactive stdin) keeps the data. Flags: `--yes`/`-y` skips the
question for scripts, `--force` deletes even when a server is running.

The running-server guard matters: DuckDB keeps the database files open, and a
probe of `localhost:8201-8205` (the same range the frontend's auto-discovery
scans, plus `PORT` if set) makes the command refuse rather than delete under a
live writer — stop the server first, or pass `--force` knowingly.

The same erase is available from the running app: the **Ops dashboard**
(`/ops`, "Uninstall — erase server data") previews exactly what would be
deleted, requires typing `uninstall`, and then the backend tears itself down
in the honest order — close listener, close every DuckDB handle, delete the
enumerated files, exit the process (the page goes offline; that is the
feature, not a failure). Same enumeration as the CLI; the erase pair sits
behind the STRICT admin gate (it fails closed with `ADMIN_TOKEN` unset —
unlike the read-only dashboard around it), so set a token to use it in-page
or run the CLI command above.

Removing the package itself is your package manager's job (`npm rm -g
my-block-explorer` for global installs; npx keeps nothing beyond npm's download
cache; a source clone is just a directory to delete). Browser-side settings
(theme, IPFS gateway, custom ABIs, search history) live in the browser's
localStorage, not on this machine's disk — export them from the app's
Settings → Backup & restore panel first if you want to keep them. The
watchlist and address annotations are server data in DuckDB, included in the
data/ directory copy.

## Running it as a service (optional)

```ini
# /etc/systemd/system/my-block-explorer.service
[Unit]
Description=My Block Explorer API
After=network.target

[Service]
WorkingDirectory=/opt/my-block-explorer
ExecStart=/usr/bin/node dist/server/cli.js
Environment=PORT=8201
Environment=ADMIN_TOKEN=change-me
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

PM2 works the same way (`pm2 start dist/server/cli.js --name explorer-api`). If
the API is reachable from other machines, put an authenticating reverse proxy in
front of it first — see [DEPLOYMENT.md](./DEPLOYMENT.md) for the security model
and an nginx sketch.

## Troubleshooting

Operator-side symptoms are also documented in the app itself, at
`/help/troubleshooting` (the Help link in the top bar, or Ctrl/Cmd+K →
"faq") — it covers the backend-offline banner, RPC provider quirks, dev-chain
resets and what `/api/health` answers with.

- **Port already in use** — `lsof -i :8201`; start on another port
  (`--port 8202` — it stays within the discovery scan range).
- **DuckDB lock / "Could not set lock on file"** — another process still holds
  the database: a still-running server, a leftover dev process, or Drizzle
  Studio. DuckDB allows a single writer per file; kill the other process.
- **Frontend shows the setup screen** — no backend answered on
  `localhost:8201-8205`; start one or enter its URL manually.
- **403 on RPC settings / cache clear** — the server has `ADMIN_TOKEN` set and
  the browser token doesn't match; fill it in the ⚙️ RPC modal. (With
  `ADMIN_TOKEN` unset these writes pass through — only the SQL console
  (`/api/sql/*`) 403s.)
- **RPC calls fail behind a firewall** — set `HTTP_PROXY`/`HTTPS_PROXY`.
