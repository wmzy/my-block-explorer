// SQL console domain: the admin-gated DuckDB query page (gate card, schema sidebar,
// editor, results and history).
// English stays byte-identical to the pre-i18n rendering.

export const sql = {
  'sql.title': 'SQL Console',
  'sql.chainInfo':
    'Read-only SELECT/WITH queries against this explorer\'s own DuckDB — every chain\'s indexed rows in one database, not a per-chain view or per-chain event files. Results cap at 500 rows.',

  'sql.gate.title': 'SQL console is locked — admin token required.',
  'sql.gate.unconfigured':
    'This backend has no ADMIN_TOKEN configured, so it rejects every SQL console request by design (the console executes raw SQL and fails closed). Start the server with a token set — for example:',
  'sql.gate.unauthorized':
    'This backend requires an admin token, and this browser has none (or a wrong one) stored. Open the settings dialog (⚙️ RPC, top right), enter the server’s ADMIN_TOKEN in the Admin token section, and save.',
  'sql.gate.unconfiguredNext':
    'Then store the same token in this browser via ⚙️ RPC → Admin token, reload this page, and the console unlocks.',
  'sql.gate.unauthorizedNote':
    'The token is stored in this browser only and is sent as the x-admin-token header on every console request.',

  'sql.sidebar.aria': 'Database schema',
  'sql.sidebar.tables': 'Tables',
  'sql.sidebar.loading': 'Loading schema…',
  'sql.sidebar.unavailable': 'Schema unavailable: {error}',
  'sql.sidebar.unknownError': 'unknown error',
  'sql.sidebar.empty': 'No tables yet — the indexer creates them as data arrives.',
  'sql.sidebar.fillTitle': 'Fill the editor with a starter query for "{table}"',

  'sql.editor.aria': 'SQL query',
  'sql.editor.running': 'Running…',
  'sql.editor.run': 'Run',
  'sql.rateCopy': 'the console allows 6 queries per minute.',
  'sql.queryFailed': 'Query failed.',
  'sql.history.title': 'Recent queries',

  'sql.results.aria': 'Query results',
  'sql.results.rowCount.one': '{count} row',
  'sql.results.rowCount.other': '{count} rows',
  'sql.results.truncatedTitle': 'The result set had more rows than the console returns',
  'sql.results.truncated':
    '⚠ showing the first 500 rows — result truncated; narrow the query (LIMIT / filters) to see the rest',
  'sql.results.empty': '0 rows — the query ran successfully and returned no rows.',
} as const;

export type SqlMessages = typeof sql;
