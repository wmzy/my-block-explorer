import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { addressService } from '../services/AddressService';
import type { DiscoveredTransaction } from '../services/AddressService';
import {
  catchupScanJob,
  createOrReplaceScanJob,
  deleteScanJob,
  getScanFindings,
  getScanJobRow,
  hydrateFindings,
  isScanJobActive,
  listInternalTransactions,
  pauseScanJob,
  resumeScanJob,
  toScanJobDto,
  validateScanJobBody,
  type ScanJobDto,
} from '../services/AddressScanService';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { setChainNameHeader } from './chain-name-header';
import { windowParam } from '../util/scanParams';

const logger = createLogger('addresses-routes');
import { getValidatedChainId, getValidatedAddress } from '../server/validation';
import { parsePaginationParams } from '../util/validation';
import { csvAttachmentHeaders } from '../util/csv';
import { formatNumber } from '../util/format';
import { chainEnvelope, formatTransactionForApi } from '../server/serialization';
import {
  createApiError,
  invalidLimitResponse,
  invalidOffsetResponse,
  readOptionalJsonBody,
  respondError,
} from '../util/api-error';
import { createRateLimiter } from '../middleware/rate-limit';
import {
  ADDRESS_EXPORT_MAX_ROWS,
  buildAddressTransactionsCsv,
} from '../services/AddressExportService';

const app = new Hono();

const WEI_VALUE_RE = /^\d+$/;
const parseWeiFilterParam = (raw: string | undefined): bigint | undefined => {
  if (raw === undefined) return undefined;
  if (!WEI_VALUE_RE.test(raw)) return undefined;
  return BigInt(raw);
};

const METHOD_SELECTOR_RE = /^0x[0-9a-fA-F]{8}$/;

app.get('/chains/:chainId/addresses/:address', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const addressInfo = await addressService.getAddressInfo(chainId, address);
    c.header('X-Data-Source', 'blockchain');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      address: addressInfo,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Address API error');
    return respondError(c, 500, 'internal_error', 'Failed to get address info');
  }
});

app.get('/chains/:chainId/addresses/:address/persistent', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const persistentData = await addressService.getPersistentAddressData(chainId, address);

    c.header('X-Data-Source', 'database');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      address,
      ...persistentData,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Address persistent data API error');
    return respondError(c, 500, 'internal_error', 'Failed to get address persistent data');
  }
});

const addressTransactionsRateLimiter = createRateLimiter({
  name: 'address-transactions',
  requestsPerMinute: 10,
  burst: 3,
});

const DEEP_SCAN_FINDINGS_LIMIT = 500;

app.get(
  '/chains/:chainId/addresses/:address/transactions',
  addressTransactionsRateLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    const { offset, limit } = parsePaginationParams(
      c.req.query('offset'),
      c.req.query('limit'),
      { maxLimit: 50, defaultOffset: 0, minOffset: 0, negativeOffset: 'reject' },
    );

    if (limit === null) {
      return invalidLimitResponse(c);
    }
    if (offset === null) {
      return invalidOffsetResponse(c);
    }

    const windowBlocks = windowParam(c.req.query('window'));

    const includeBalanceHistory = c.req.query('balanceHistory') === '1';

    const echoParam = (raw: string | undefined): string | undefined =>
      raw !== undefined && raw !== '' ? raw : undefined;
    const rawFromAddress = echoParam(c.req.query('fromAddress'));
    const rawToAddress = echoParam(c.req.query('toAddress'));
    const rawMinValue = echoParam(c.req.query('minValue'));
    const rawMaxValue = echoParam(c.req.query('maxValue'));
    const rawMethod = echoParam(c.req.query('method'));

    let fromAddressFilter: string | undefined;
    if (rawFromAddress !== undefined) {
      try {
        fromAddressFilter = getValidatedAddress(rawFromAddress);
      } catch {
        return respondError(c, 400, 'invalid_address', 'fromAddress must be a valid hex address');
      }
    }
    let toAddressFilter: string | undefined;
    if (rawToAddress !== undefined) {
      try {
        toAddressFilter = getValidatedAddress(rawToAddress);
      } catch {
        return respondError(c, 400, 'invalid_address', 'toAddress must be a valid hex address');
      }
    }
    const parsedMinValue = parseWeiFilterParam(rawMinValue);
    const parsedMaxValue = parseWeiFilterParam(rawMaxValue);
    if (rawMinValue !== undefined && parsedMinValue === undefined) {
      return respondError(
        c,
        400,
        'invalid_value',
        'minValue must be a non-negative integer wei amount',
      );
    }
    if (rawMaxValue !== undefined && parsedMaxValue === undefined) {
      return respondError(
        c,
        400,
        'invalid_value',
        'maxValue must be a non-negative integer wei amount',
      );
    }
    if (rawMethod !== undefined && !METHOD_SELECTOR_RE.test(rawMethod)) {
      return respondError(
        c,
        400,
        'invalid_method',
        'method must be a 0x-prefixed 4-byte selector (0x + 8 hex characters)',
      );
    }
    const methodFilter = rawMethod !== undefined ? rawMethod.toLowerCase() : undefined;

    const txFilters =
      fromAddressFilter === undefined &&
      toAddressFilter === undefined &&
      parsedMinValue === undefined &&
      parsedMaxValue === undefined &&
      methodFilter === undefined
        ? undefined
        : {
            ...(fromAddressFilter !== undefined ? { fromAddress: fromAddressFilter } : {}),
            ...(toAddressFilter !== undefined ? { toAddress: toAddressFilter } : {}),
            ...(parsedMinValue !== undefined ? { minValue: parsedMinValue } : {}),
            ...(parsedMaxValue !== undefined ? { maxValue: parsedMaxValue } : {}),
            ...(methodFilter !== undefined ? { method: methodFilter } : {}),
          };

    try {
      let scanJobDto: ScanJobDto | undefined;
      let deepScanFindings: DiscoveredTransaction[] | undefined;
      let findingsMerged = false;
      let findingsTruncated = false;
      try {
        const scanJobRow = await getScanJobRow(chainId, address);
        if (scanJobRow) {
          scanJobDto = toScanJobDto(scanJobRow);
          const findingRows = await getScanFindings(chainId, address, {
            limit: DEEP_SCAN_FINDINGS_LIMIT + 1,
          });
          findingsTruncated = findingRows.length > DEEP_SCAN_FINDINGS_LIMIT;
          const keptRows = findingsTruncated
            ? findingRows.slice(0, DEEP_SCAN_FINDINGS_LIMIT)
            : findingRows;
          if (keptRows.length === 0) {
            findingsMerged = true;
          } else {
            try {
              deepScanFindings = await hydrateFindings(chainId, address, keptRows);
              findingsMerged = true;
            } catch (error) {
              logger.warn(
                { err: error, chainId, address },
                'Deep-scan findings hydration failed; serving heuristic-only list',
              );
            }
          }
        }
      } catch (error) {
        logger.error({ err: error, chainId, address }, 'Deep-scan state read failed');
        return c.json(
          createApiError(
            503,
            'scan_state_unavailable',
            'Could not read the deep-scan state for this address. Retry shortly.',
          ),
          503,
        );
      }

      const result = await addressService.getAddressTransactions(
        chainId,
        address,
        limit,
        offset,
        windowBlocks,
        {
          includeBalancePoints: includeBalanceHistory,
          ...(deepScanFindings ? { deepScanFindings } : {}),
          ...(txFilters ? { filters: txFilters } : {}),
        },
      );
      c.header('X-Data-Source', result.method);
      setChainNameHeader(c, chainId);

      const totalPages = Math.max(1, Math.ceil(result.total / limit));
      const coverageLifted =
        scanJobDto?.coverage === 'complete' && findingsMerged && !findingsTruncated;

      const responseData = chainEnvelope(chainId, {
        address,
        transactions: result.transactions.map(formatTransactionForApi),
        total: result.total,
        pagination: {
          offset,
          limit,
          totalPages,
          total: result.total,
        },
        method: result.method,
        coverage: coverageLifted ? 'complete' : result.coverage,
        reason: coverageLifted ? 'deep-scan' : result.reason,
        searchWindowBlocks: result.searchWindowBlocks,
        ...(result.source ? { source: result.source } : {}),
        ...(result.indexerFallback ? { indexerFallback: result.indexerFallback } : {}),
        ...(includeBalanceHistory
          ? {
              balancePoints: result.balancePoints ?? [],
              balancePointsCount: result.balancePoints?.length ?? 0,
            }
          : {}),
        ...(txFilters
          ? {
              filtersApplied: {
                ...(rawFromAddress !== undefined ? { fromAddress: rawFromAddress } : {}),
                ...(rawToAddress !== undefined ? { toAddress: rawToAddress } : {}),
                ...(rawMinValue !== undefined ? { minValue: rawMinValue } : {}),
                ...(rawMaxValue !== undefined ? { maxValue: rawMaxValue } : {}),
                ...(rawMethod !== undefined ? { method: rawMethod } : {}),
              },
            }
          : {}),
        ...(scanJobDto ? { deepScan: scanJobDto, findingsTruncated } : {}),
      });

      return c.json(responseData);
    } catch (error) {
      logger.error({ err: error }, 'Address transactions API error');
      return respondError(c, 500, 'internal_error', 'Failed to get address transactions');
    }
  },
);

const addressTransactionsExportRateLimiter = createRateLimiter({
  name: 'address-transactions-export',
  requestsPerMinute: 5,
  burst: 2,
});
app.get(
  '/chains/:chainId/addresses/:address/transactions/export',
  addressTransactionsExportRateLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    const windowBlocks = windowParam(c.req.query('window'));

    const { offset } = parsePaginationParams(c.req.query('offset'), undefined, {
      negativeOffset: 'reject',
    });
    if (offset === null) {
      return invalidOffsetResponse(c);
    }

    try {
      const result = await addressService.getAddressTransactions(
        chainId,
        address,
        ADDRESS_EXPORT_MAX_ROWS,
        offset,
        windowBlocks,
      );

      if (result.total > ADDRESS_EXPORT_MAX_ROWS) {
        return respondError(
          c,
          400,
          'too_many_rows',
          `Export limited to ${formatNumber(ADDRESS_EXPORT_MAX_ROWS)} rows; ${formatNumber(result.total)} discovered — narrow the window`,
        );
      }

      const csv = buildAddressTransactionsCsv(result.transactions);

      for (const [name, value] of Object.entries(
        csvAttachmentHeaders('address-transactions', chainId, address.toLowerCase()),
      )) {
        c.header(name, value);
      }
      return c.body(csv);
    } catch (error) {
      logger.error({ err: error }, 'Address transactions export API error');
      return respondError(c, 500, 'internal_error', 'Failed to export address transactions');
    }
  },
);

const addressScanWriteLimiter = createRateLimiter({
  name: 'address-scan-write',
  requestsPerMinute: 3,
  burst: 2,
});

app.post(
  '/chains/:chainId/addresses/:address/scan',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    const rawBody = await readOptionalJsonBody(c);
    const body = rawBody === undefined ? {} : rawBody;

    const validated = validateScanJobBody(body);
    if (!validated.ok) {
      return respondError(c, 400, 'invalid_bounds', validated.message);
    }

    try {
      const outcome = await createOrReplaceScanJob(chainId, address, {
        fromBlock: validated.fromBlock,
        toBlock: validated.toBlock,
        force: validated.force,
        includeTraces: validated.includeTraces,
      });
      if (!outcome.ok) {
        return respondError(c, 400, 'invalid_bounds', outcome.message);
      }
      if (outcome.result.outcome === 'conflict') {
        return respondError(c, 400, 'scan_conflict', outcome.result.message);
      }

      setChainNameHeader(c, chainId);
      return c.json(
        toScanJobDto(outcome.result.job),
        outcome.result.outcome === 'created' ? 202 : 200,
      );
    } catch (error) {
      logger.error({ err: error }, 'Create address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to create address scan');
    }
  },
);

app.get('/chains/:chainId/addresses/:address/scan', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const row = await getScanJobRow(chainId, address);
    if (!row) {
      return respondError(c, 404, 'no_scan_job', 'No scan job exists for this address');
    }
    setChainNameHeader(c, chainId);
    return c.json(toScanJobDto(row));
  } catch (error) {
    logger.error({ err: error }, 'Get address scan API error');
    return respondError(c, 500, 'internal_error', 'Failed to get address scan');
  }
});

app.get('/chains/:chainId/addresses/:address/scan/internal-transactions', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  const { offset, limit } = parsePaginationParams(c.req.query('offset'), c.req.query('limit'), {
    negativeOffset: 'reject',
    defaultLimit: 50,
    maxLimit: 100,
  });

  if (offset === null) {
    return invalidOffsetResponse(c);
  }
  if (limit === null) {
    return invalidLimitResponse(c);
  }

  try {
    const page = await listInternalTransactions(chainId, address, {
      offset,
      limit,
    });
    setChainNameHeader(c, chainId);
    return c.json(page);
  } catch (error) {
    logger.error({ err: error }, 'List scan internal transactions API error');
    return respondError(c, 500, 'internal_error', 'Failed to list internal transactions');
  }
});

app.post(
  '/chains/:chainId/addresses/:address/scan/pause',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      const row = await getScanJobRow(chainId, address);
      if (row?.status !== 'running' || !isScanJobActive(chainId, address)) {
        return respondError(
          c,
          400,
          'invalid_state',
          `Scan job is not running (status: ${row?.status ?? 'none'})`,
        );
      }

      pauseScanJob(chainId, address);

      setChainNameHeader(c, chainId);
      return c.json(toScanJobDto(row), 202);
    } catch (error) {
      logger.error({ err: error }, 'Pause address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to pause address scan');
    }
  },
);

app.post(
  '/chains/:chainId/addresses/:address/scan/resume',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      const resumed = await resumeScanJob(chainId, address);
      if (!resumed.ok) {
        return respondError(c, 400, 'invalid_state', resumed.message);
      }

      setChainNameHeader(c, chainId);
      return c.json(toScanJobDto(resumed.job), 202);
    } catch (error) {
      logger.error({ err: error }, 'Resume address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to resume address scan');
    }
  },
);

app.post(
  '/chains/:chainId/addresses/:address/scan/catchup',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      const result = await catchupScanJob(chainId, address);
      if (!result.ok) {
        if (result.error === 'no_scan_job') {
          return respondError(c, 404, 'no_scan_job', 'No scan job exists for this address');
        }
        return respondError(c, 400, result.error, result.message);
      }

      setChainNameHeader(c, chainId);
      return c.json(toScanJobDto(result.job), 202);
    } catch (error) {
      logger.error({ err: error }, 'Catch up address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to catch up address scan');
    }
  },
);

app.delete(
  '/chains/:chainId/addresses/:address/scan',
  requireAdminTokenIfConfigured,
  addressScanWriteLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      await deleteScanJob(chainId, address);
      return c.body(null, 204);
    } catch (error) {
      logger.error({ err: error }, 'Delete address scan API error');
      return respondError(c, 500, 'internal_error', 'Failed to delete address scan');
    }
  },
);

export default app;
