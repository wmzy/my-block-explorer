import { Hono } from 'hono';
import { appVersion } from '../version';
import type { OpenApiDocument } from './openapi/builder';
import { corePaths } from './openapi/paths/core';
import { addressesPaths } from './openapi/paths/addresses';
import { contractsPaths } from './openapi/paths/contracts';
import { eventsPaths } from './openapi/paths/events';
import { configPaths } from './openapi/paths/config';
import { metadataPacksPaths } from './openapi/paths/metadataPacks';
import { opsPaths } from './openapi/paths/ops';

export const openApiDocument: OpenApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'My Block Explorer API',
    version: appVersion(),
    description:
      'Hand-maintained OpenAPI description of this local block explorer\'s backend. ' +
      'It covers the stable core surface; docs/API.md and the route modules under ' +
      'src/routes/ remain the source of truth — where this document and the code ' +
      'disagree, the code wins. Response schemas are deliberately loose (documented ' +
      'field names, not exhaustive JSON Schema). Reads are open; writes are gated by ' +
      'the `x-admin-token` header in two tiers (see each operation\'s description). ' +
      'Common response headers: X-Data-Source, X-Chain-Name (the chain name with every ' +
      'character outside printable Latin-1 percent-encoded as UTF-8, and "%" as %25, so ' +
      'a Unicode chain name never breaks the header). Failures return ' +
      '{ "error": string, "message"?: string } with conventional status codes.',
  },
  servers: [
    {
      url: '/api',
      description:
        'Relative form — resolves against whatever host serves this explorer ' +
        '(the standalone server, or the Vite dev server proxying /api to it).',
    },
    {
      url: '/',
      description:
        'Host-root form — only for /debug/db/query, the one documented path that ' +
        'lives outside the /api prefix (it is mounted conditionally; see its entry).',
    },
  ],
  tags: [
    { name: 'Meta', description: 'Endpoint index, liveness/posture probe, and this document.' },
    {
      name: 'Search',
      description: 'Universal and chain-scoped search (address / tx hash / block number).',
    },
    { name: 'Stats', description: 'Cross-chain aggregate statistics.' },
    { name: 'Blocks', description: 'Block reads and the SSE block stream.' },
    { name: 'Transactions', description: 'Transaction detail and lists.' },
    {
      name: 'Addresses',
      description: 'Persistent address data, heuristic transaction history, transfers, approvals.',
    },
    { name: 'Deep Scan', description: 'Persistent resumable address transaction-discovery jobs.' },
    { name: 'Contracts', description: 'Cached source/ABI and read/simulate/gas interactions.' },
    { name: 'Storage', description: 'Verified storage layouts and live storage slot reads.' },
    {
      name: 'Verification',
      description: 'Sourcify submission, manual local-trust marks, local compile checks.',
    },
    { name: 'Events', description: 'Per-contract range-based event indexing and querying.' },
    {
      name: 'Signatures',
      description: 'Batched function-selector / event-topic0 lookup (openchain-backed cache).',
    },
    {
      name: 'Labels',
      description: 'Per-address annotations pinned to a chain, plus the cross-chain list.',
    },
    {
      name: 'Metadata Packs',
      description:
        'Optional metadata packs (token logos, public labels, phishing addresses) — ' +
        'catalog-only distribution, data downloaded only on explicit install.',
    },
    { name: 'Custom Chains', description: 'User-registered EVM chains outside viem/chains.' },
    { name: 'Chains', description: 'Chain-scoped cache maintenance.' },
    {
      name: 'RPC Configs',
      description: 'Server-wide per-chain RPC overrides (URLs redacted for untrusted readers).',
    },
    {
      name: 'Index Sources',
      description:
        'Per-chain address-history index source configuration (URLs redacted for untrusted readers).',
    },
    {
      name: 'Watch',
      description: 'Server-side address watch subscriptions with webhook delivery.',
    },
    { name: 'Ops', description: 'Local operator dashboard snapshot.' },
    {
      name: 'SQL Console',
      description: 'Read-only queries against the explorer\'s own DuckDB (strict admin).',
    },
    {
      name: 'Debug',
      description:
        'Development-only raw SQL surface — mounted solely when ENABLE_DEBUG_API=1.',
    },
  ],
  paths: {
    ...corePaths,
    ...addressesPaths,
    ...contractsPaths,
    ...eventsPaths,
    ...configPaths,
    ...metadataPacksPaths,
    ...opsPaths,
  },
};

const specJson = JSON.stringify(openApiDocument);

const app = new Hono();

app.get('/openapi.json', c => {
  c.header('Cache-Control', 'public, max-age=3600');
  c.header('Content-Type', 'application/json');
  return c.body(specJson);
});

export default app;
