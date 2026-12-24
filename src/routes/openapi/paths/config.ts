import type { PathItemObject } from '../builder';
import { AUTH_OPEN, AUTH_OPT_IN, addressParam, arr, bool, chainIdParam, chainProps, error, fields, int, jsonBody, noContent, ok, q, str } from '../builder';

export const configPaths: Record<string, PathItemObject> = {
  '/signatures': {
    get: {
      tags: ['Signatures'],
      summary: 'Batched selector / topic0 signature lookup',
      description:
          `Repeatable \`function\` (0x + 8 hex) and \`event\` (0x + 64 hex) query params, ` +
          `each also accepting comma-batched values; ≤25 unique selectors per call. ` +
          `Served from the DuckDB cache first, openchain-backed. ${AUTH_OPEN}`,
      operationId: 'lookupSignatures',
      parameters: [
        q('function', 'Repeatable 4-byte function selector (0x + 8 hex chars, lowercase).', {
          type: 'string',
          pattern: '^0x[0-9a-f]{8}$',
        }),
        q('event', 'Repeatable 32-byte event topic0 hash (0x + 64 hex chars, lowercase).', {
          type: 'string',
          pattern: '^0x[0-9a-f]{64}$',
        }),
      ],
      responses: {
        200: ok(
          fields({
            results: fields(
              {},
              'selector → { kind, signatures, source } | { kind, signatures: [], notFound } | { unavailable: true }',
            ),
          }),
        ),
        400: error('400', 'invalid_selector / too_many_selectors.'),
      },
    },
  },

  '/chains/{chainId}/labels/{address}': {
    get: {
      tags: ['Labels'],
      summary: 'Read one address label',
      description: `A missing label is an explicit 404, never 200-with-nulls. ${AUTH_OPEN}`,
      operationId: 'getAddressLabel',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            label: str(),
            note: str(),
            source: str('builtin | pack | user'),
            updatedAt: str('ISO-8601 UTC; null when no row timestamp is recorded'),
          }),
        ),
        404: error('404', 'label_not_found.'),
      },
    },
    put: {
      tags: ['Labels'],
      summary: 'Upsert an address label (full replace)',
      description:
          `label 1–64 chars, note ≤500 chars — violations → 400 invalid_label. PUT over ` +
          `a builtin row converts it to user (user intent wins). ${AUTH_OPT_IN}`,
      operationId: 'upsertAddressLabel',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          label: str('Required, 1–64 chars'),
          note: str('Optional, ≤500 chars'),
        }),
      ),
      responses: {
        200: ok(fields({ label: str(), note: str(), source: str() })),
        400: error('400', 'invalid_label.'),
      },
    },
    delete: {
      tags: ['Labels'],
      summary: 'Delete an address label',
      description: `Absent label → 404 (idempotence would hide typos). ${AUTH_OPT_IN}`,
      operationId: 'deleteAddressLabel',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        204: noContent('Label removed.'),
        404: error('404', 'No label at this key.'),
      },
    },
  },
  '/labels': {
    get: {
      tags: ['Labels'],
      summary: 'List all labels across chains',
      description:
          `Backs the settings modal's backup/restore export. Ordered by (chainId, ` +
          `address); served no-store. Rate limit 10/min · burst 3. ${AUTH_OPT_IN}`,
      operationId: 'listAllLabels',
      responses: {
        200: ok(
          fields({
            labels: arr(
              fields({
                chainId: int(),
                address: str(),
                label: str(),
                note: str(),
                source: str('builtin | pack | user'),
                updatedAt: str(),
              }),
            ),
          }),
        ),
      },
    },
  },
  '/labels/export': {
    get: {
      tags: ['Labels'],
      summary: 'Export every label as CSV',
      description:
          `All label rows ordered by (chainId, address) as \`text/csv; charset=utf-8\` with ` +
          `header \`chainId,address,label,note,source,updatedAt\`; fields are RFC 4180 ` +
          `escaped and sent as an attachment with no-store. Rate limit 10/min · burst 3. ` +
          `${AUTH_OPT_IN}`,
      operationId: 'exportLabelsCsv',
      responses: {
        200: {
          description: 'CSV attachment (labels-<timestamp>.csv).',
          content: {
            'text/csv': {
              schema: fields({}, 'CSV rows starting with chainId,address,label,note,source,updatedAt'),
            },
          },
        },
        500: error('500', 'internal_error.'),
      },
    },
  },
  '/labels/import': {
    post: {
      tags: ['Labels'],
      summary: 'Import labels from CSV',
      description:
          `Body is raw CSV text (\`text/csv\`, ≤2,000,000 characters; larger → 413 ` +
          `payload_too_large). The header must include chainId and address ` +
          `(case-insensitive, trimmed; label and note are optional; other columns are ` +
          `ignored). \`source\` is forced to user — imported rows overwrite existing ` +
          `builtin, pack and user rows at the same (chainId, address). Invalid rows are ` +
          `skipped and reported (first 20 with line + reason); >50,000 records → 400 ` +
          `too_many_rows. Valid rows are upserted in one transaction. Rate limit 3/min ` +
          `· burst 2. ${AUTH_OPT_IN}`,
      operationId: 'importLabelsCsv',
      requestBody: {
        required: true,
        description: 'Raw CSV text (text/csv).',
        content: {
          'text/csv': {
            schema: fields(
              {},
              'CSV rows starting with chainId,address,label,note; source/updatedAt and extra columns are ignored',
            ),
          },
        },
      },
      responses: {
        200: ok(
          fields({
            imported: int('Valid rows upserted as user labels'),
            invalid: int('Invalid rows skipped'),
            invalidRows: arr(
              fields({
                line: int('1-based physical line of the first row of the record'),
                reason: str(),
              }),
              'First 20 invalid rows',
            ),
          }),
        ),
        400: error('400', 'invalid_csv / too_many_rows.'),
        413: error('413', 'payload_too_large.'),
        500: error('500', 'internal_error.'),
      },
    },
  },

  '/chains/custom': {
    get: {
      tags: ['Custom Chains'],
      summary: 'List registered custom chains',
      description:
          `rpcUrl is the full URL only for CORS-allowlisted Origins / Origin-less ` +
          `loopback sockets; everyone else gets scheme + host and urlRedacted: true. ${AUTH_OPEN}`,
      operationId: 'listCustomChains',
      responses: {
        200: ok(
          fields({
            chains: arr(
              fields({
                chainId: int(),
                name: str(),
                symbol: str(),
                decimals: int(),
                rpcUrl: str('Full or redacted per reader trust'),
                urlRedacted: bool(),
              }),
            ),
          }),
        ),
      },
    },
    post: {
      tags: ['Custom Chains'],
      summary: 'Register a custom chain (probe-first)',
      description:
          `Probes the endpoint's eth_chainId before storing — the reported id IS the ` +
          `registration's chain id. 409 chain_already_known when viem ships the id ` +
          `(use the RPC override panel instead). Rate limit 5/min · burst 2. ${AUTH_OPT_IN}`,
      operationId: 'registerCustomChain',
      requestBody: jsonBody(
        fields({
          rpcUrl: str('Required — absolute http(s) URL'),
          name: str(
            'Default "Chain {id}"; trimmed, 1–64 characters, no control characters ' +
            '(Unicode allowed — echoed in X-Chain-Name percent-encoded)',
          ),
          symbol: str('Default "ETH"'),
          decimals: int('0–256, default 18'),
        }),
      ),
      responses: {
        201: ok(
          fields({
            chainId: int(),
            name: str(),
            symbol: str(),
            decimals: int(),
            rpcUrl: str(),
          }),
        ),
        400: error(
          '400',
          'invalid_url / invalid_name / invalid_fields / invalid_json.',
        ),
        409: error('409', 'chain_already_known.'),
        502: error('502', 'rpc_unreachable / rpc_invalid_response.'),
      },
    },
  },
  '/chains/custom/{chainId}': {
    delete: {
      tags: ['Custom Chains'],
      summary: 'Remove a custom-chain registration',
      description: `The RPC manager hot-reloads and the chain stops resolving. ${AUTH_OPT_IN}`,
      operationId: 'deleteCustomChain',
      parameters: [
        {
          name: 'chainId',
          in: 'path',
          required: true,
          description: 'Registered chain id.',
          schema: int(),
        },
      ],
      responses: {
        204: noContent('Registration removed.'),
        400: error('400', 'invalid_chain_id.'),
        404: error('404', 'Nothing registered under this id.'),
      },
    },
  },

  '/rpc-configs': {
    get: {
      tags: ['RPC Configs'],
      summary: 'List server-wide RPC overrides',
      description:
          `Endpoint URLs are redacted to scheme + host for any reader the CORS policy ` +
          `does not trust (they may embed API keys); every entry carries ` +
          `urlRedacted so clients can tell. ${AUTH_OPEN}`,
      operationId: 'listRpcConfigs',
      responses: {
        200: ok(
          fields({
            configs: arr(
              fields({
                chainId: int(),
                name: str(),
                url: str('Full or scheme+host per reader trust'),
                urlRedacted: bool(),
                supportsHistory: bool(),
                maxEventRange: int(),
              }),
            ),
          }),
        ),
      },
    },
    post: {
      tags: ['RPC Configs'],
      summary: 'Upsert an RPC override',
      description:
          `Applies to the backend for all users; the server-wide RPC hot-reloads. ` +
          `Violations → 400 with a machine-readable code. ${AUTH_OPT_IN}`,
      operationId: 'upsertRpcConfig',
      requestBody: jsonBody(
        fields({
          chainId: int('Required — positive integer naming a supported chain'),
          name: str('Required'),
          url: str('Required — absolute http(s) URL'),
          supportsHistory: bool('Optional'),
          maxEventRange: int('Optional — positive integer'),
        }),
      ),
      responses: {
        200: ok(fields({ success: bool(), action: str('created | replaced') })),
        400: error(
          '400',
          'invalid_chain_id / invalid_url / invalid_name / invalid_fields / missing_fields / invalid_json.',
        ),
      },
    },
  },
  '/rpc-configs/{chainId}': {
    delete: {
      tags: ['RPC Configs'],
      summary: 'Remove an RPC override',
      description: AUTH_OPT_IN,
      operationId: 'deleteRpcConfig',
      parameters: [
        {
          name: 'chainId',
          in: 'path',
          required: true,
          description: 'Chain id of the override.',
          schema: int(),
        },
      ],
      responses: {
        200: ok(fields({ success: bool() })),
      },
    },
  },

  '/index-sources': {
    get: {
      tags: ['Index Sources'],
      summary: 'List effective address-history index sources plus the shipped catalog',
      description:
          `DB-configured sources (origin "db") plus INDEXER_TX_APIS env entries for ` +
          `chains without a DB row (origin "env" — a DB row always wins). baseUrl is ` +
          `the full URL only for CORS-allowlisted Origins / Origin-less loopback ` +
          `sockets; everyone else gets scheme + host and urlRedacted: true. catalog is ` +
          `the shipped directory of keyless public endpoints (no explorer data ` +
          `bundled). Only source configuration is stored — external indexed history ` +
          `is never persisted. ${AUTH_OPEN}`,
      operationId: 'listIndexSources',
      responses: {
        200: ok(
          fields({
            sources: arr(
              fields({
                chainId: int(),
                host: str(),
                baseUrl: str('Full or scheme+host per reader trust'),
                urlRedacted: bool(),
                origin: str('db | env'),
                updatedAt: str('ISO-8601 UTC — DB rows only'),
              }),
            ),
            catalog: arr(
              fields({
                chainId: int(),
                name: str(),
                baseUrl: str(),
                host: str(),
                notes: str(),
              }),
            ),
          }),
        ),
      },
    },
    post: {
      tags: ['Index Sources'],
      summary: 'Upsert an address-history index source (probe-first)',
      description:
          `Probes the endpoint's Etherscan-compatible ` +
          `\`module=account&action=txlist\` contract before writing: HTTP errors, ` +
          `non-JSON bodies and NOTOK envelopes are rejected with 422 probe_failed and ` +
          `nothing is stored. chainId need not be a built-in chain. Only the source ` +
          `configuration is persisted — external indexed history is never stored. ` +
          `Rate limit 5/min · burst 2. ${AUTH_OPT_IN}`,
      operationId: 'upsertIndexSource',
      requestBody: jsonBody(
        fields({
          chainId: int('Required — positive integer (custom chains allowed)'),
          url: str('Required — absolute http(s) URL, no embedded credentials'),
          address: str('Optional — 0x-prefixed EVM address used for the probe'),
        }),
      ),
      responses: {
        200: ok(fields({ success: bool(), action: str('created | replaced') })),
        400: error(
          '400',
          'missing_fields / invalid_chain_id / invalid_url / invalid_address / invalid_json.',
        ),
        422: error(
          '422',
          'probe_failed — the endpoint did not answer the Etherscan txlist contract.',
        ),
      },
    },
  },
  '/index-sources/{chainId}': {
    delete: {
      tags: ['Index Sources'],
      summary: 'Remove a configured address-history index source',
      description:
          `Deletes the DB row and clears cached address-history results. A chain whose ` +
          `source comes from INDEXER_TX_APIS is env-managed: 409 managed_by_env (remove ` +
          `it from the env var). ${AUTH_OPT_IN}`,
      operationId: 'deleteIndexSource',
      parameters: [chainIdParam()],
      responses: {
        200: ok(fields({ success: bool() })),
        400: error('400', 'invalid_chain_id.'),
        404: error('404', 'not_found — no index source configured for this chain.'),
        409: error('409', 'managed_by_env.'),
      },
    },
  },

  '/chains/{chainId}/watch': {
    get: {
      tags: ['Watch'],
      summary: 'List watch subscriptions for a chain',
      description: `Open read, served no-store, oldest-first. ${AUTH_OPEN}`,
      operationId: 'listWatchSubscriptions',
      parameters: [chainIdParam()],
      responses: {
        200: ok(
          fields({
            subscriptions: arr(
              fields({
                chainId: int(),
                address: str(),
                label: str(),
                webhookUrl: str('null when no webhook is configured'),
                webhookStatus: str('ok | \'failed: …\' | null'),
                webhookLastAt: str(),
                lastProcessedBlock: str(
                  'Decimal string | null until the first tick baselines the row',
                ),
                createdAt: str(),
                updatedAt: str(),
              }),
            ),
          }),
        ),
      },
    },
  },
  '/chains/{chainId}/watch/{address}': {
    put: {
      tags: ['Watch'],
      summary: 'Upsert a watch subscription',
      description:
          `Watching starts at the subscription moment — it never walks history; gaps ` +
          `wider than 200 blocks are skipped and reported as gap events. Cap 25 per ` +
          `chain (400 watch_full); requires a configured RPC for the chain ` +
          `(400 no_rpc_config). Rate limit 5/min · burst 2. ${AUTH_OPT_IN}`,
      operationId: 'upsertWatchSubscription',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          label: str('≤64 chars (the shared address-label budget); null/empty clears; absent = unchanged'),
          webhookUrl: str('http(s), ≤512 chars else 400 invalid_webhook_url; null/empty clears'),
        }),
        'An empty body is a valid "no label" upsert.',
      ),
      responses: {
        200: ok(fields({ subscription: fields({}, 'The stored subscription row') })),
        400: error('400', 'invalid_webhook_url / watch_full / no_rpc_config.'),
      },
    },
    delete: {
      tags: ['Watch'],
      summary: 'Remove a watch subscription',
      description: `Unknown address → 404. ${AUTH_OPT_IN}`,
      operationId: 'deleteWatchSubscription',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        204: noContent('Subscription removed.'),
        404: error('404', 'watch_not_found.'),
      },
    },
  },
  '/chains/{chainId}/watch/events': {
    get: {
      tags: ['Watch'],
      summary: 'Recent watch events (ring buffer)',
      description:
          `Newest-first slice of the in-memory ring buffer (last 100 kept), no-store. ` +
          `An oversized limit is served honestly at the cap; non-integer/non-positive → ` +
          `400 invalid_limit. ${AUTH_OPEN}`,
      operationId: 'listWatchEvents',
      parameters: [
        chainIdParam(),
        q('limit', 'Default 25, capped at 100.', { type: 'integer', default: 25 }),
      ],
      responses: {
        200: ok(
          fields({
            events: arr(
              fields({
                kind: str('log | gap'),
                chainId: int(),
                address: str(),
                blockNumber: int(),
                detectedAt: str(),
              }),
            ),
          }),
        ),
        400: error('400', 'invalid_limit.'),
      },
    },
  },

};
