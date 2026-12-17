// Shared vocabulary of the hand-maintained OpenAPI document: the loose
// OpenAPI 3.1-shaped types, the schema/response/parameter builders and the
// shapes reused across path groups. Pure helpers — no paths live here; the
// document is assembled in src/routes/openapi.ts.
import { z } from 'zod';
import { listPaginationSchema } from '../../util/validation';

// ---------------------------------------------------------------------------
// Minimal local document types — OpenAPI 3.1-shaped, intentionally loose.
// ---------------------------------------------------------------------------

export type SchemaType = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';

export type SchemaObject = {
  type: SchemaType;
  description?: string;
  items?: SchemaObject;
  /** Documented default for query params (display-only; the code clamps). */
  default?: string | number | boolean;
  /** Numeric bounds emitted by the zod→JSON-Schema generator. */
  minimum?: number;
  maximum?: number;
  /** Restricted value set (e.g. the literal-'1' opt-in flags). */
  enum?: string[];
  /** Regular expression the value must match (e.g. selector shapes). */
  pattern?: string;
};

export type ObjectSchema = SchemaObject & {
  type: 'object';
  properties?: Record<string, SchemaObject>;
};

export type MediaTypeName = 'application/json' | 'text/csv' | 'text/event-stream';

export type ResponseObject = {
  description: string;
  content?: Partial<Record<MediaTypeName, { schema: ObjectSchema }>>;
};

export type ParameterObject = {
  name: string;
  in: 'path' | 'query';
  required: boolean;
  description: string;
  schema: SchemaObject;
};

export type RequestBodyObject = {
  required: boolean;
  description?: string;
  content: { 'application/json': { schema: ObjectSchema } };
};

export type OperationObject = {
  tags: string[];
  summary: string;
  description: string;
  operationId: string;
  parameters?: ParameterObject[];
  requestBody?: RequestBodyObject;
  responses: Record<string, ResponseObject>;
  // OpenAPI 3.1 operation-level server override — used by the one debug
  // path that lives outside the /api prefix.
  servers?: { url: string }[];
};

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

export type PathItemObject = Partial<Record<HttpMethod, OperationObject>>;

export type OpenApiDocument = {
  openapi: string;
  info: {
    title: string;
    version: string;
    description: string;
  };
  servers: Array<{ url: string; description: string }>;
  tags: Array<{ name: string; description: string }>;
  paths: Record<string, PathItemObject>;
};

// ---------------------------------------------------------------------------
// Small builders — the spec is data, these keep it readable.
// ---------------------------------------------------------------------------

export const str = (description?: string): SchemaObject => ({
  type: 'string',
  ...(description ? { description } : {}),
});

export const int = (description?: string): SchemaObject => ({
  type: 'integer',
  ...(description ? { description } : {}),
});

export const bool = (description?: string): SchemaObject => ({
  type: 'boolean',
  ...(description ? { description } : {}),
});

export const arr = (items: SchemaObject, description?: string): SchemaObject => ({
  type: 'array',
  items,
  ...(description ? { description } : {}),
});

export const fields = (properties: Record<string, SchemaObject>, description?: string): ObjectSchema => ({
  type: 'object',
  properties,
  ...(description ? { description } : {}),
});

export const ok = (schema: ObjectSchema, description = 'Success.'): ResponseObject => ({
  description,
  content: { 'application/json': { schema } },
});

export const errorBody = fields({
  error: str('Machine-readable reason code'),
  message: str('Optional human-readable detail'),
});

export const error = (status: string, description: string): ResponseObject => ({
  description,
  content: { 'application/json': { schema: errorBody } },
});

export const noContent = (description: string): ResponseObject => ({ description });

export const jsonBody = (schema: ObjectSchema, description?: string): RequestBodyObject => ({
  required: true,
  ...(description ? { description } : {}),
  content: { 'application/json': { schema } },
});

export const chainIdParam = (): ParameterObject => ({
  name: 'chainId',
  in: 'path',
  required: true,
  description:
    'EVM chain id — any viem/chains entry or a user-registered custom chain. ' +
    'Unknown ids → 400 { "error": "Unsupported chain" }.',
  schema: int('Chain id as a decimal integer'),
});

export const addressParam = (): ParameterObject => ({
  name: 'address',
  in: 'path',
  required: true,
  description: 'Hex EVM address (checksummed or all-lowercase).',
  schema: str('0x-prefixed 20-byte hex address'),
});

export const q = (name: string, description: string, schema?: SchemaObject): ParameterObject => ({
  name,
  in: 'query',
  required: false,
  description,
  schema: schema ?? str(),
});

/**
 * Pagination query params GENERATED from the zod-owned list contract
 * (util/validation listPaginationSchema) — the parser and this spec share
 * one definition. Per-route caps/defaults extend the same schema, so the
 * documented minimums/defaults cannot drift from the code.
 */
export const generatedPaginationParams = (
  defaultLimit: number,
  maxLimit: number,
): ParameterObject[] => {
  const schema = listPaginationSchema.extend({
    limit: z.number().int().min(1).max(maxLimit).default(defaultLimit),
  });
  const { properties } = z.toJSONSchema(schema) as {
    properties?: Record<string, SchemaObject>;
  };
  return [
    q('offset', 'Zero-based row offset (default 0).', properties?.offset ?? int()),
    q(
      'limit',
      `Page size (default ${defaultLimit}, max ${maxLimit}).`,
      properties?.limit ?? int(),
    ),
  ];
};

// Auth tier notes (mirrors the 🔓/🔐/🔒 legend in docs/API.md).
export const AUTH_OPEN = '🔓 Open — no authentication required.';
export const AUTH_OPT_IN =
  '🔐 Admin (opt-in tier): send the `x-admin-token` header matching the server\'s ' +
  'ADMIN_TOKEN env — enforced only when ADMIN_TOKEN is configured; a zero-config ' +
  'local session passes through.';
export const AUTH_STRICT =
  '🔒 Admin (fail-closed tier): requires ADMIN_TOKEN to be configured on the server ' +
  'plus the `x-admin-token` header on the request — 403 otherwise.';

export const tsProp: SchemaObject = str('Response timestamp (ISO-8601 UTC)');
export const chainProps: Record<string, SchemaObject> = {
  chainId: int(),
  chainName: str(),
};

// Shared loose response shapes.
export const transactionShape: SchemaObject = fields({
  hash: str(),
  blockNumber: int(),
  from: str(),
  to: str(),
  value: str('Decimal-string wei (BigInt-exact)'),
  timestamp: str(),
});

export const scanJobShape: ObjectSchema = fields({
  status: str('pending | running | paused | error | complete'),
  fromBlock: int(),
  toBlock: int(),
  cursorBlock: int('Highest contiguously verified block; fromBlock-1 before progress'),
  blocksWalked: int(),
  blocksTotal: int(),
  txsFound: int(),
  errorMessage: str('null unless status = error'),
  coverage: str('\'complete\' only for a finished genesis-anchored walk, else null'),
  updatedAt: str(),
});

// ---------------------------------------------------------------------------
// The document itself.
// ---------------------------------------------------------------------------
