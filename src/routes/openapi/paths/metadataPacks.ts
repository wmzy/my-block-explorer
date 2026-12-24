import type { ParameterObject, PathItemObject, SchemaObject } from '../builder';
import {
  AUTH_OPEN,
  AUTH_OPT_IN,
  addressParam,
  arr,
  bool,
  chainIdParam,
  error,
  fields,
  int,
  noContent,
  ok,
  str,
} from '../builder';

const packIdParam = (): ParameterObject => ({
  name: 'packId',
  in: 'path',
  required: true,
  description: 'Catalog pack id (e.g. token-logos, public-labels, phishing-addresses).',
  schema: str(),
});

const packShape: SchemaObject = fields({
  id: str(),
  name: str(),
  description: str(),
  source: str('Upstream project that publishes the datasets'),
  sourceUrl: str(),
  license: str(),
  licenseUrl: str(),
  notes: str(),
  datasets: arr(
    fields({
      label: str('Dataset name (filename or per-chain tokenlist label)'),
      chainId: int('Present on single-chain datasets'),
      url: str('Absolute https URL downloaded only on explicit install'),
    }),
    'Dataset descriptors — nothing here is downloaded until install',
  ),
  installed: bool(),
  installedAt: str('ISO-8601 UTC; null when not installed'),
  updatedAt: str('ISO-8601 UTC; null when not installed'),
  itemCount: int('Rows the installed pack contributed; null when not installed'),
  inCatalog: bool('False for rows left over from an earlier catalog'),
});

export const metadataPacksPaths: Record<string, PathItemObject> = {
  '/metadata-packs': {
    get: {
      tags: ['Metadata Packs'],
      summary: 'List metadata packs and their install state',
      description:
        `Catalog entries in catalog order merged with the installed rows in DuckDB. ` +
        `Listing ships only the catalog and manifests — no pack data is downloaded ` +
        `until a user explicitly installs one (decision 5, ` +
        `docs/adr/0010-catalog-only-distribution.md). Rows installed from an earlier ` +
        `catalog are appended with inCatalog: false. Rate limit 30/min · burst 10. ${AUTH_OPEN}`,
      operationId: 'listMetadataPacks',
      responses: {
        200: ok(fields({ packs: arr(packShape) })),
        500: error('500', 'internal_error.'),
      },
    },
  },
  '/metadata-packs/{packId}/install': {
    post: {
      tags: ['Metadata Packs'],
      summary: 'Download and install a metadata pack',
      description:
        `Downloads every dataset of the pack from its upstream URL (bounded parallel ` +
        `downloads, 300 s timeout and 25 MB cap per dataset, network-level failures retried up to 3 times) and replaces the pack's ` +
        `rows in one transaction. Any download or parse failure fails the whole ` +
        `install — nothing is persisted. Built-in and user labels win over pack ` +
        `labels; reinstalling replaces only the pack's rows. Rate limit 2/min · ` +
        `burst 1. ${AUTH_OPT_IN}`,
      operationId: 'installMetadataPack',
      parameters: [packIdParam()],
      responses: {
        200: ok(
          fields({
            pack: packShape,
            accepted: int('Rows accepted by the parsers across all datasets'),
            skipped: int('Rows skipped (malformed, duplicate, or shadowed by existing rows)'),
            datasets: arr(
              fields({
                label: str(),
                accepted: int(),
                skipped: int(),
              }),
            ),
            durationMs: int('Wall-clock install duration'),
          }),
        ),
        404: error('404', 'pack_not_found.'),
        502: error('502', 'pack_download_failed / pack_parse_failed.'),
        500: error('500', 'internal_error.'),
      },
    },
  },
  '/metadata-packs/{packId}': {
    delete: {
      tags: ['Metadata Packs'],
      summary: 'Remove an installed metadata pack',
      description:
        `Deletes the pack's rows and its metadata_packs row in one transaction; for ` +
        `token-logos the cached logo directory is removed too. Rate limit 4/min · ` +
        `burst 2. ${AUTH_OPT_IN}`,
      operationId: 'removeMetadataPack',
      parameters: [packIdParam()],
      responses: {
        204: noContent('Pack data and its install row removed.'),
        404: error('404', 'pack_not_found / pack_not_installed.'),
        500: error('500', 'internal_error.'),
      },
    },
  },
  '/chains/{chainId}/tokens/{address}/logo': {
    get: {
      tags: ['Metadata Packs'],
      summary: 'Token logo image (from the installed token-logos pack)',
      description:
        `Serves the token's logo from the server-side file cache, fetching it once ` +
        `from the tokenlist logoURI host (https only, 1 MB cap) on a cache miss. ` +
        `PNG / JPEG / WebP / GIF only — SVG and other types are rejected. Needs the ` +
        `token-logos pack installed; failures are an explicit 404, never a placeholder. ` +
        `Rate limit 120/min · burst 30. ${AUTH_OPEN}`,
      operationId: 'getTokenLogo',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: {
          description:
            'Logo image bytes. Content-Type is image/png, image/jpeg, image/webp or ' +
            'image/gif; sent with Cache-Control: public, max-age=3600, ' +
            `X-Content-Type-Options: nosniff and Content-Security-Policy: default-src 'none'; frame-ancestors 'none'.`,
        },
        400: error('400', 'invalid_request.'),
        404: error('404', 'logo_not_found.'),
        500: error('500', 'internal_error.'),
      },
    },
  },
};
