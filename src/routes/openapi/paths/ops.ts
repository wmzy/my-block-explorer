import type { PathItemObject } from '../builder';
import { AUTH_OPT_IN, AUTH_STRICT, arr, bool, chainIdParam, error, fields, int, jsonBody, ok, str } from '../builder';

const artifactItemSchema = fields({
  dir: str('Configured artifact dir, as written in ARTIFACT_DIRS'),
  path: str('Artifact file path relative to dir'),
  kind: str('foundry-artifact | hardhat-build-info'),
  contractName: str('File.sol:Name'),
  compilerVersion: str('solc long version the artifact targets'),
  status: str('verified | already-verified | unmatched | skipped | error'),
  chainId: int('Chain the matching deployment was found on'),
  address: str('Checksummed deployed address'),
  tier: str('exact | matches-metadata-only'),
  reason: str('Why this artifact ended in its status'),
});

const artifactSummarySchema = fields(
  {
    configured: bool('ARTIFACT_DIRS is configured'),
    dirs: arr(str(), 'Configured dirs, as written'),
    missingDirs: arr(str(), 'Configured entries that do not exist or are not directories'),
    running: bool('A scan is in flight'),
    lastScanAt: str('ISO-8601 UTC scan start time of the last completed scan (null before it)'),
    durationMs: int('Last scan duration in milliseconds (null before the first scan)'),
    counts: fields({
      artifacts: int('Items found by the last scan, before the 100-item display cap'),
      verified: int(),
      alreadyVerified: int(),
      unmatched: int(),
      skipped: int(),
      errors: int(),
    }),
    items: arr(artifactItemSchema, 'First 100 items sorted by dir then path'),
    chainErrors: arr(fields({ chainId: int(), message: str() }), 'Per-chain RPC failures'),
    scanError: str('Top-level scan errors, e.g. an unreadable directory (absent when none)'),
  },
  'Artifact auto-verification snapshot — always an object, never degraded.',
);

export const opsPaths: Record<string, PathItemObject> = {
  '/ops/summary': {
    get: {
      tags: ['Ops'],
      summary: 'Operator dashboard snapshot',
      description:
          `Sections assemble with Promise.allSettled — a failing section degrades to ` +
          `{error: "unavailable"} for that key only, never a 500. \`artifacts\` is the ` +
          `ARTIFACT_DIRS auto-verification snapshot and never degrades. Rate limit 6/min · ` +
          `burst 3. ${AUTH_OPT_IN}`,
      operationId: 'getOpsSummary',
      responses: {
        200: ok(
          fields({
            meta: fields(
              { version: str(), uptimeSeconds: int(), timestamp: str() },
              'Process-local facts that cannot fail.',
            ),
            storage: fields({
              mainDbBytes: int(),
              perChainDbFiles: arr(
                fields({
                  chainType: str(),
                  name: str(),
                  chainId: int(),
                  bytes: int(),
                  mtime: str(),
                }),
              ),
              solcCache: fields({ files: int(), bytes: int() }),
            }),
            indexing: fields({
              total: int(),
              chains: arr(fields({ chainId: int(), statuses: fields({}), total: int() })),
            }),
            watch: fields({
              total: int(),
              subscriptions: arr(
                fields({ chainId: int(), address: str(), webhookConfigured: bool() }),
              ),
            }),
            rateLimit: fields({}, 'Per-bucket hits/rejected totals — no per-client data'),
            deepScan: fields({ total: int(), byStatus: fields({}) }),
            artifacts: artifactSummarySchema,
          }),
        ),
      },
    },
  },

  '/ops/artifacts/rescan': {
    post: {
      tags: ['Ops'],
      summary: 'Rescan ARTIFACT_DIRS and return the artifact verification snapshot',
      description:
          `Walks every configured artifact dir, compiles each new artifact once, matches its ` +
          `runtime bytecode against candidate chains and persists matches with ` +
          `verificationSource "artifact". A rescan while a scan is already running shares that ` +
          `scan instead of starting a second one. Rate limit 4/min · burst 2. ${AUTH_OPT_IN}`,
      operationId: 'rescanOpsArtifacts',
      responses: {
        200: ok(artifactSummarySchema),
      },
    },
  },

  '/ops/uninstall/preview': {
    post: {
      tags: ['Ops'],
      summary: 'Enumerate what POST /ops/uninstall would delete',
      description:
          `Same enumeration as the CLI (\`my-block-explorer uninstall\`): the main DuckDB ` +
          `(via DATABASE_URL), the solc cache and the IDE scratch ` +
          `dir — nothing is deleted here. Rate limit 4/min · burst 3. ${AUTH_STRICT}`,
      operationId: 'previewOpsUninstall',
      responses: {
        200: ok(
          fields({
            targets: arr(
              fields({
                kind: str(),
                path: str('Absolute path on the backend disk'),
                label: str('Display form, cwd-relative when applicable'),
                exists: bool(),
                bytes: int(),
                files: int(),
              }),
            ),
            existingBytes: int(),
            existingFiles: int(),
            confirmPhrase: str('The exact string the execute endpoint demands'),
          }),
        ),
      },
    },
  },

  '/ops/uninstall': {
    post: {
      tags: ['Ops'],
      summary: 'Erase this explorer’s data and exit the backend',
      description:
          `Self-destruct: answers 202 immediately, then the backend closes its listeners ` +
          `and DuckDB handles, deletes every enumerated target and exits. The body must ` +
          `carry {"confirm": "uninstall"} verbatim; a second arm attempt inside the grace ` +
          `window is a 409. Rate limit 4/min · burst 3. ${AUTH_STRICT}`,
      operationId: 'executeOpsUninstall',
      requestBody: jsonBody(
        fields({
          confirm: str('Required — the literal string "uninstall"'),
        }),
      ),
      responses: {
        202: ok(fields({ status: str('scheduled'), graceMs: int() })),
        400: error('400', 'invalid_json / confirmation_mismatch'),
        409: error('409', 'already_scheduled — the process is already shutting down'),
      },
    },
  },

  '/sql/query': {
    post: {
      tags: ['SQL Console'],
      summary: 'Run a read-only query against the explorer\'s DuckDB',
      description:
          `Single statement only, must start with SELECT/WITH; DML/DDL/attach keywords ` +
          `rejected anywhere. Capped at 500 rows (truncated: true beyond); cells ` +
          `normalized for JSON. Rate limit 6/min · burst 3. ${AUTH_STRICT}`,
      operationId: 'querySqlConsole',
      requestBody: jsonBody(
        fields({
          sql: str('Required — the SQL text'),
        }),
      ),
      responses: {
        200: ok(
          fields({
            columns: arr(str(), 'Deduped DuckDB-style column names (a, a:1, …)'),
            rows: arr(
              arr(str(), 'Cell values normalized: bigint→string, Date→ISO UTC, binary→0x-hex'),
            ),
            rowCount: int(),
            truncated: bool(),
          }),
        ),
        400: error('400', 'invalid_query (message carries the real DuckDB error).'),
      },
    },
  },
  '/sql/tables': {
    get: {
      tags: ['SQL Console'],
      summary: 'Main-schema table browser',
      description: `Tables and column names from information_schema (schema main). ${AUTH_STRICT}`,
      operationId: 'listSqlTables',
      responses: {
        200: ok(
          fields({
            tables: arr(fields({ table: str(), columns: arr(str()) })),
          }),
        ),
      },
    },
  },

  '/chains/{chainId}/cached-data': {
    delete: {
      tags: ['Chains'],
      summary: 'Clear a chain\'s cached data (dev-chain reset recovery)',
      description:
          `Drops this chain's cached contract sources, storage layouts, browse cache ` +
          `(blocks, transactions) AND its indexed side (events, ranges, deep-scan jobs, ` +
          `findings, internal txs) — caches refetch on demand, indexes rebuild by ` +
          `re-indexing. Labels, watches, custom chains and RPC configs are untouched. ` +
          `${AUTH_OPT_IN}`,
      operationId: 'clearChainCachedData',
      parameters: [chainIdParam()],
      responses: {
        200: ok(
          fields({
            cleared: fields({}, 'Per-kind cleared counts'),
            scope: fields({
              cleared: arr(str()),
              untouched: str('What was deliberately left alone, as a sentence'),
            }),
          }),
        ),
      },
    },
  },

  '/debug/db/query': {
    post: {
      tags: ['Debug'],
      summary: 'Raw SQL against the explorer DuckDB (development only)',
      description:
          `CONDITIONALLY MOUNTED: this path exists only when the server boots with ` +
          `ENABLE_DEBUG_API=1 (off by default; a non-loopback HOST refuses to boot with ` +
          `it unless ALLOW_INSECURE_START=1 — see src/startupChecks.ts). Host-root ` +
          `path — resolve against the servers[1] entry, not the /api prefix. ` +
          `Fail-closed: ADMIN_TOKEN must be configured and sent as x-admin-token (403 otherwise). ` +
          `${AUTH_STRICT}`,
      operationId: 'debugDbQuery',
      servers: [{ url: '/' }],
      requestBody: jsonBody(fields({ sql: str('Required — the SQL text') })),
      responses: {
        200: ok(
          fields({
            success: bool(),
            rowCount: int(),
            rows: arr(fields({}, 'Row objects — cells unnormalized')),
          }),
        ),
        400: error('400', 'Missing or invalid sql parameter.'),
        500: error('500', 'Query failed (generic message; the cause is logged server-side).'),
      },
    },
  },
};
