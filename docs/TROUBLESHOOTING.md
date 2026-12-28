# Troubleshooting

Symptom-first fixes for the problems that actually occur. The in-app `/help`
explains how to _use_ the explorer; `docs/` explains how it is built, and this
page is for when it refuses to work. Most "403" answers come from the request
guards described in [SECURITY.md](./SECURITY.md).

## The backend will not start, or two backends fight

**The second server refuses the DuckDB file.** DuckDB allows a single writer per
database file. Causes: `pnpm dev` and `pnpm dev:server` running together, a
leftover process from an earlier run (including a vitest worker that opened
`data/blockchain.db`), or two Docker containers pointed at one `data/`
directory. The second opener refuses the database and leaves the WAL untouched —
it is a lock conflict, not corruption. Stop the other process
(`pgrep -af "tsx watch src/cli.ts"`, `pgrep -af vitest`), wait for it to exit,
start again. Never "fix" this by deleting the `.wal` file.

## HTTP answers you did not expect

**`403 forbidden_host` — you opened the API under a name that is not
`localhost`.** Any LAN IP (`http://192.168.1.10:8201`), a Docker-published port
reached from another machine, or a reverse proxy's hostname
(`proxy_set_header Host $host`) hits the host guard. List the name in
`ALLOWED_HOSTS`
(`ALLOWED_HOSTS=192.168.1.10,explorer.lan,explorer-api.example.com`) and
restart. `*` allows any host — only behind an authenticating proxy.

**`403 cross_site_write_rejected` — the page's origin is not on the CORS
allowlist.** A static-hosted frontend talking to a backend elsewhere must be
allowlisted: `CORS_ALLOWED_ORIGINS=http://<page-host>` (or `FRONTEND_URL`).

**Writes return `403` with "Admin operations are disabled"** — that is the
fail-closed tier: the SQL console and the Ops uninstall pair need a token even
on localhost. Set `ADMIN_TOKEN` on the server and enter it in the ⚙️ RPC modal.

**Everything returns `403 "Invalid admin token"` after you set `ADMIN_TOKEN`** —
the browser still holds an old (or no) token. Re-enter it in the ⚙️ RPC modal
("Admin token (stored in this browser)"); it lives in that browser's
localStorage, so another browser or a private window starts empty.

**`429 rate_limited`** — per-endpoint token buckets
([API.md](./API.md#rate-limiting--startup-security-checks)). Loopback binds get
10× budgets; a non-loopback `HOST` gets the listed numbers.
`RATE_LIMIT_DISABLED=1` turns them off for load tests.

**`502 rpc_unreachable` / "Unsupported chain"** — the chain's RPC is wrong or
the chain is unknown. Register custom chains with `POST /api/chains/custom` (it
probes `eth_chainId` first) or set a per-chain RPC override in the ⚙️ RPC modal.

## The frontend cannot find the backend

**"Backend not found" banner, or the setup screen keeps re-probing.** A
static-hosted page only scans `localhost:8201-8205`; it can never discover a
remote backend. Enter the backend URL manually once (it persists), and make the
backend allow the page's origin (`CORS_ALLOWED_ORIGINS`). Documents served by
the API itself are same-origin and skip discovery — if you see the setup screen
under `http://localhost:8201/`, the static directory was not served
(`SERVE_STATIC_DIR`).

**The hosted demo disagrees with your `npx` backend.** The GitHub Pages frontend
is built from `main` while `npx` pulls the last published version; the two
artifacts can be published at different times. Build both from the same source
(`pnpm build` + `pnpm start`) instead of debugging the mismatch.

**The UI shows "backend offline" while `curl /api/health` works.** The browser
is blocked by CORS, not by the backend: check `CORS_ALLOWED_ORIGINS` for the
exact origin (scheme + host + port) the page is served from.

## Docker

**Every boot-time query fails on Fedora/RHEL.** SELinux denies the container
access to a plain bind mount. Use `-v "$PWD/data:/app/data:Z"` (compose already
does).

**"Permission denied" writing `blockchain.db`.** The container runs as uid 1000;
the host directory must exist and be writable by that user — `mkdir -p data`
before the first run, `sudo chown -R 1000:1000 data` for a directory created by
an older root-running image.

**Port 8201 works from the host but not from the LAN.** Two things are required
together: publish on all interfaces (`-p 8201:8201`; compose's default binds
`127.0.0.1` only) and list the hostname/IP in `ALLOWED_HOSTS` — otherwise the
host guard answers `403 forbidden_host`.

## Data

**"This is not a SQLite file" from a SQLite client.** `data/blockchain.db` is a
DuckDB database. Inspect it with the in-app SQL console (`/sql`) or the DuckDB
CLI.

**Backup copies fail or look corrupt.** DuckDB is single-writer; a hot copy of a
database being written is not safe. Stop the server, copy `data/`, start again.

**Metadata pack install fails on a slow network.** Each dataset download has a
300 s timeout and a 25 MB cap; network-level failures are retried and the reason
ends up on the Ops card. Check that the dataset host is reachable from the
server process (outbound proxy: `HTTPS_PROXY`, see the README configuration
table).

## Live views

**The block list stops updating behind nginx.** The live feed is an SSE stream;
nginx buffers responses by default. Disable buffering for the API location
(`proxy_buffering off`, long `proxy_read_timeout`) — the sketch in
[DEPLOYMENT.md](./DEPLOYMENT.md#reachable-by-others) has the directives. The UI
silently falls back to polling in the meantime, so a stale-looking page is the
symptom, not an error.
