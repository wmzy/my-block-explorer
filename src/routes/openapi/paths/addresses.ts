import type { PathItemObject } from '../builder';
import { AUTH_OPEN, AUTH_OPT_IN, addressParam, arr, bool, chainIdParam, chainProps, error, fields, generatedPaginationParams, int, jsonBody, noContent, ok, q, scanJobShape, str, transactionShape, tsProp } from '../builder';

export const addressesPaths: Record<string, PathItemObject> = {
  '/chains/{chainId}/addresses/{address}': {
    get: {
      tags: ['Addresses'],
      summary: 'Persistent address data',
      description:
          `Persistent (DuckDB) data only — no balance, no transaction count; the UI ` +
          `reads those live from RPC. ${AUTH_OPEN}`,
      operationId: 'getAddressInfo',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: fields(
              {
                phishing: fields(
                  {
                    tag: str('Dataset tag (e.g. Fake_Phishing3901)'),
                    labels: str('Dataset label column (e.g. phish-hack)'),
                    sourceChainId: int('Chain the dataset entry came from'),
                  },
                  'Present only when an installed phishing-addresses pack flags the address',
                ),
              },
              'Persistent address record (labels, contract metadata, …, optional phishing flag)',
            ),
            timestamp: tsProp,
          }),
        ),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/persistent': {
    get: {
      tags: ['Addresses'],
      summary: 'Persistent address data (explicit alias)',
      description: `Same payload as GET .../addresses/{address}, explicit variant. ${AUTH_OPEN}`,
      operationId: 'getAddressPersistentData',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields(
            {
              ...chainProps,
              address: str('Address echoed'),
              timestamp: tsProp,
            },
            'Plus the persistent fields spread at the top level.',
          ),
        ),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/transactions': {
    get: {
      tags: ['Addresses'],
      summary: 'Heuristic transaction history',
      description:
          `Balance-change binary-search discovery (NOT complete history — see coverage). ` +
          `total counts discovered transactions only; coverage is never 'complete' via ` +
          `the heuristic alone (a finished genesis-anchored deep scan is the only lift). ` +
          `Additive filter params (fromAddress/toAddress/minValue/maxValue/method) ` +
          `narrow the SAME cached discovered set — no new scan, coverage never claimed. ` +
          `Rate limit 10/min · burst 3. ${AUTH_OPEN}`,
      operationId: 'listAddressTransactions',
      parameters: [
        chainIdParam(),
        addressParam(),
        ...generatedPaginationParams(20, 50),
        q(
          'window',
          'Search window in blocks (plain decimal 1–50,000,000 only; junk, empty or out-of-range falls back to the tiered default).',
          int(),
        ),
        q(
          'balanceHistory',
          'Opt in with the literal \'1\' only: adds balancePoints + balancePointsCount.',
          {
            type: 'string',
            enum: ['1'],
          },
        ),
        q(
          'fromAddress',
          'Filter: sender address (400 invalid_address on bad shape).',
          str('hex address'),
        ),
        q(
          'toAddress',
          'Filter: recipient address (400 invalid_address on bad shape).',
          str('hex address'),
        ),
        q(
          'minValue',
          'Filter: minimum value, non-negative integer wei string (400 invalid_value).',
          str('decimal wei'),
        ),
        q(
          'maxValue',
          'Filter: maximum value, non-negative integer wei string (400 invalid_value).',
          str('decimal wei'),
        ),
        q('method', 'Filter: executed function selector (400 invalid_method otherwise).', {
          type: 'string',
          pattern: '^0x[0-9a-fA-F]{8}$',
          description: '0x + 8 hex characters',
        }),
      ],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            transactions: arr(transactionShape),
            total: int('Discovered (or filtered) count — never the nonce'),
            pagination: fields({ page: int(), limit: int(), totalPages: int(), total: int() }),
            method: str('Discovery method tag (also the X-Data-Source header)'),
            coverage: str('complete | partial | none'),
            reason: str('Why coverage is what it is (deep-scan lifts report \'deep-scan\')'),
            searchWindowBlocks: int('Effective discovery window'),
            balancePoints: arr(
              fields({
                blockNumber: int(),
                timestamp: str(),
                cumulativeValue: str('Cumulative discovered native-value delta, decimal string'),
              }),
              'Present only with balanceHistory=1; first point anchors at 0',
            ),
            balancePointsCount: int('Present only with balanceHistory=1'),
            filtersApplied: fields(
              {},
              'Echo of filter params exactly as received — present only when ≥1 filter was sent',
            ),
            deepScan: scanJobShape,
            findingsTruncated: bool(
              'Present with deepScan: true when the persisted findings exceeded the ' +
              'read bound (newest 500 merged) — coverage is never lifted to complete ' +
              'while truncated',
            ),
            timestamp: tsProp,
          }),
        ),
        400: error(
          '400',
          'invalid_limit / invalid_offset / invalid_address / invalid_value / invalid_method.',
        ),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/transactions/export': {
    get: {
      tags: ['Addresses'],
      summary: 'CSV export of the discovered transaction set',
      description:
          `Same discovered set (and same params/validation) as the transactions list, ` +
          `serialized as CSV — the download always matches what the list shows. ` +
          `Refuses (400 too_many_rows) instead of silently truncating. Rate limit ` +
          `5/min · burst 2. ${AUTH_OPEN}`,
      operationId: 'exportAddressTransactions',
      parameters: [
        chainIdParam(),
        addressParam(),
        q('window', 'Search window in blocks (same semantics as the list endpoint).', int()),
        q('offset', 'Non-negative integer row offset for chunked exports (default 0).', {
          type: 'integer',
          default: 0,
        }),
      ],
      responses: {
        200: {
          description:
              'CSV attachment (text/csv; Content-Disposition filename carries chain/address/timestamp).',
          content: { 'text/csv': { schema: fields({}, 'CSV rows of the discovered set') } },
        },
        400: error('400', 'invalid_offset / too_many_rows.'),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/transfers': {
    get: {
      tags: ['Addresses'],
      summary: 'On-demand token-transfer scan',
      description:
          `ERC-20/721/1155 transfer list via eth_getLogs (no DuckDB writes), cached ~60s ` +
          `per address+window. Rows carry logStandard when the log shape proves it. ` +
          `Rate limit 10/min · burst 3. ${AUTH_OPEN}`,
      operationId: 'listAddressTransfers',
      parameters: [
        chainIdParam(),
        addressParam(),
        q('cursor', '0-based cursor into the scanned set.', { type: 'integer', default: 0 }),
        q('limit', 'Page size (1–100).', { type: 'integer', default: 25 }),
        q(
          'window',
          'Scanned range in blocks (plain decimal 1–50,000,000; junk/out-of-range falls back to the tiered default).',
          int(),
        ),
        q('refresh', 'Literal \'1\' skips the ~60s scan cache (a genuine re-scan).', {
          type: 'string',
          enum: ['1'],
        }),
        q('mode', 'Row filter shape; an explicit unknown value → 400 invalid_mode.', {
          type: 'string',
          enum: ['token', 'participant'],
          default: 'participant',
        }),
      ],
      responses: {
        200: ok(
          fields({
            transfers: arr(
              fields({
                token: str(),
                from: str(),
                to: str(),
                value: str(),
                logStandard: str('erc20 | erc721 | erc1155 (when provable from log shape)'),
              }),
            ),
            nextCursor: str('Opaque continuation cursor, null on the last page'),
            coverage: str('complete | partial'),
            windowBlocks: int(),
            scannedAt: str('First-scan time of the cache entry (ISO-8601)'),
            mode: str('Filter shape that produced these rows'),
          }),
        ),
        400: error('400', 'invalid_mode.'),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/approvals': {
    get: {
      tags: ['Addresses'],
      summary: 'Read-only approvals viewer',
      description:
          `Owner-filtered Approval/ApprovalForAll sweeps → distinct pairs/triples → ` +
          `Multicall3 current-state reads (capped at 100 across kinds → truncated: ` +
          `true). Rate limit 10/min · burst 3. ${AUTH_OPEN}`,
      operationId: 'listAddressApprovals',
      parameters: [
        chainIdParam(),
        addressParam(),
        q('window', 'Sweep window in blocks.', int()),
        q('refresh', 'Literal \'1\' skips the scan cache.', { type: 'string', enum: ['1'] }),
      ],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            approvals: arr(
              fields({
                kind: str('erc20 | erc721 | erc1155'),
                token: str(),
                spender: str(),
                allowance: str('erc20: BigInt-exact decimal string'),
                isMax: bool('erc20: allowance ≥ 2^128 sentinel'),
                tokenId: str('erc721/erc1155'),
              }),
            ),
            scannedAt: str(),
            windowBlocks: int(),
            coverage: str('Window-scoped, never full-history'),
            pairCount: int('Pre-cap discovery total across all kinds'),
            truncated: bool(),
            history: arr(
              fields({}, 'Raw retained approval events, newest-first (absent when none)'),
            ),
            historyTruncated: bool(),
          }),
        ),
      },
    },
  },

  '/chains/{chainId}/addresses/{address}/scan': {
    post: {
      tags: ['Deep Scan'],
      summary: 'Start (or idempotently return) a deep-scan job',
      description:
          `Persistent resumable address tx discovery. Bounds resolve once at creation. ` +
          `202 created · 200 idempotent (equal bounds; also restarts an errored/paused ` +
          `job) · 400 scan_conflict for different bounds without force (force replaces ` +
          `bounds, wipes findings, resets the cursor). Rate limit 3/min · burst 2. ${AUTH_OPT_IN}`,
      operationId: 'startAddressScan',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          fromBlock: str('number or \'earliest\' (default earliest)'),
          toBlock: str('number or \'latest\' (default latest)'),
          force: bool('Replace an existing job with different bounds'),
          includeTraces: bool(
            'Opt into internal-transaction tracing when the provider supports it',
          ),
        }),
        'All fields optional; tags resolve once at creation.',
      ),
      responses: {
        200: ok(scanJobShape, 'Idempotent — existing job with equal bounds.'),
        202: ok(scanJobShape, 'Job created (background walk started).'),
        400: error('400', 'invalid_bounds / scan_conflict.'),
      },
    },
    get: {
      tags: ['Deep Scan'],
      summary: 'Read the deep-scan job',
      description: AUTH_OPEN,
      operationId: 'getAddressScanJob',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(scanJobShape),
        404: error('404', 'no_scan_job.'),
      },
    },
    delete: {
      tags: ['Deep Scan'],
      summary: 'Remove the job row and its findings',
      description: `Idempotent delete (204). ${AUTH_OPT_IN}`,
      operationId: 'deleteAddressScan',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        204: noContent('Job and findings removed.'),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/scan/internal-transactions': {
    get: {
      tags: ['Deep Scan'],
      summary: 'Internal transactions recorded by a traced deep scan',
      description:
          `Paginated newest-first page over trace rows a traced walk recorded. No rows ` +
          `(unknown address, tracing not opted in, unsupported provider) is an honest ` +
          `empty page, never an error. ${AUTH_OPEN}`,
      operationId: 'listAddressScanInternalTransactions',
      parameters: [
        chainIdParam(),
        addressParam(),
        q('limit', 'Page size.', { type: 'integer', default: 20 }),
        q('offset', 'Pagination offset.', { type: 'integer', default: 0 }),
      ],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            transactions: arr(
              fields({
                blockNumber: int(),
                transactionHash: str(),
                from: str(),
                to: str(),
                value: str('Decimal-string wei'),
              }),
            ),
            total: int(),
            timestamp: tsProp,
          }),
        ),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/scan/pause': {
    post: {
      tags: ['Deep Scan'],
      summary: 'Pause a running deep scan',
      description: `202 {job}; settles at its last checkpointed cursor. 400 invalid_state when not running. ${AUTH_OPT_IN}`,
      operationId: 'pauseAddressScan',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        202: ok(scanJobShape),
        400: error('400', 'invalid_state.'),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/scan/resume': {
    post: {
      tags: ['Deep Scan'],
      summary: 'Resume a paused deep scan',
      description: `202 {job}; 400 invalid_state when not paused (errored jobs recover via same-bounds POST .../scan). ${AUTH_OPT_IN}`,
      operationId: 'resumeAddressScan',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        202: ok(scanJobShape),
        400: error('400', 'invalid_state.'),
      },
    },
  },
  '/chains/{chainId}/addresses/{address}/scan/catchup': {
    post: {
      tags: ['Deep Scan'],
      summary: 'Extend a settled walk to the current chain head',
      description:
          `Preserves cursor + findings (no re-walk; blocksTotal recomputed). 202 {job}; ` +
          `404 no_scan_job; 400 invalid_state when running; 400 already_caught_up. ${AUTH_OPT_IN}`,
      operationId: 'catchupAddressScan',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        202: ok(scanJobShape),
        400: error('400', 'invalid_state / already_caught_up.'),
        404: error('404', 'no_scan_job.'),
      },
    },
  },

};
