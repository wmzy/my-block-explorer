// OpenAPI path items — health/search/stream.
// Hand-maintained like the rest of the document (see src/routes/openapi.ts);
// assembled there in document order.
import type { PathItemObject } from '../builder';
import { AUTH_OPEN, arr, bool, chainIdParam, error, fields, int, ok, q, str } from '../builder';

export const corePaths: Record<string, PathItemObject> = {
  '/': {
    get: {
      tags: ['Meta'],
      summary: 'Endpoint index',
      description: `Static index of the API's main entry points. ${AUTH_OPEN}`,
      operationId: 'getApiIndex',
      responses: {
        200: ok(
          fields({
            name: str(),
            version: str('App version (same source as /health)'),
            description: str(),
            endpoints: arr(str(), 'Array of GET path templates (API_ENDPOINT_DIRECTORY in src/api-app.ts)'),
          }),
        ),
      },
    },
  },
  '/health': {
    get: {
      tags: ['Meta'],
      summary: 'Liveness and deployment posture',
      description:
          `Used by frontend service discovery. The two booleans let an operator verify ` +
          `the security posture from outside. ${AUTH_OPEN}`,
      operationId: 'getHealth',
      responses: {
        200: ok(
          fields({
            status: str('"ok"'),
            adminTokenConfigured: bool(),
            debugApiEnabled: bool(),
            version: str(),
            timestamp: str(),
          }),
        ),
      },
    },
  },
  '/openapi.json': {
    get: {
      tags: ['Meta'],
      summary: 'This OpenAPI document',
      description:
          `The hand-maintained OpenAPI description of the stable core surface. ` +
          `Served with a generous Cache-Control (public, max-age=3600); it leaks no ` +
          `secrets, so it is deliberately ungated. ${AUTH_OPEN}`,
      operationId: 'getOpenapiDocument',
      responses: {
        200: ok(fields({}, 'The OpenAPI document itself (this file\'s content).')),
      },
    },
  },

  '/search': {
    get: {
      tags: ['Search'],
      summary: 'Detect and resolve a search query',
      description:
          `Detects address / tx hash / block number. With a valid chainId, hash and ` +
          `block-number queries resolve on that chain directly; without one they return ` +
          `needsChain + the curated popular-chain picker. Rate limit 30/min · burst 10. ${
            AUTH_OPEN
          }`,
      operationId: 'searchGlobal',
      parameters: [
        q('q', 'Search term (address, tx hash, block number, or free text).', {
          type: 'string',
        }),
        q('chainId', 'Optional chain hint — scopes hash/block resolution.', int()),
      ],
      responses: {
        200: ok(
          fields({
            found: bool(),
            type: str('Detected type'),
            query: str('Sanitized input'),
            searchedChainId: int('Chain free-text/address search actually ran on'),
            needsChain: bool('Present when a hash/block query is ambiguous'),
            scope: str('"popular" alongside supportedChains'),
            supportedChains: arr(
              fields({
                chainId: int(),
                name: str(),
                symbol: str(),
              }),
            ),
            suggestionsChainId: str('Chain suggestion data resolved on (number | null)'),
            degraded: bool('Present when suggestion enrichment failed'),
            timestamp: str(),
          }),
        ),
        400: error('400', 'missing_query.'),
      },
    },
  },
  '/chains/{chainId}/search': {
    get: {
      tags: ['Search'],
      summary: 'Chain-scoped search',
      description:
          `Same detection as /search but pinned to the path chain — no picker round-trip. ` +
          `Echoes suggestionsChainId (equals the path chain when suggestion data exists). ${
            AUTH_OPEN
          }`,
      operationId: 'searchOnChain',
      parameters: [chainIdParam(), q('q', 'Search term.', { type: 'string' })],
      responses: {
        200: ok(
          fields({
            found: bool(),
            type: str(),
            query: str(),
            suggestionsChainId: str('number | null'),
            timestamp: str(),
          }),
        ),
        400: error('400', 'unsupported_chain / missing_query.'),
      },
    },
  },

  '/chains/{chainId}/blocks/stream': {
    get: {
      tags: ['Blocks'],
      summary: 'SSE stream of new blocks',
      description:
          `Server-Sent Events (hono/streaming): one \`block\` event per new block; the ` +
          `connect-time head is a baseline (no event). Heartbeat comment every 15s; ` +
          `catch-up capped at the 10 newest blocks after a stall; reorg head-drops ` +
          `resync the baseline. When watch subscriptions exist for the chain, named ` +
          `\`watch\` events ride the same stream. Unknown chain / no RPC / 10 consecutive ` +
          `poll failures → one \`error\` event, then close. Rate limit 12/min · burst 6. ${
            AUTH_OPEN
          }`,
      operationId: 'streamBlocks',
      parameters: [chainIdParam()],
      responses: {
        200: {
          description: 'SSE stream (text/event-stream).',
          content: {
            'text/event-stream': {
              schema: fields({
                event: str('block | watch | error'),
                data: str(
                  'JSON payload; block events carry {number, hash, parentHash, timestamp, miner, transactionCount, gasUsed, gasLimit, baseFeePerGas?, sizeBytes?}',
                ),
              }),
            },
          },
        },
        429: error('429', 'Rate limited (Retry-After header set).'),
      },
    },
  },

};
