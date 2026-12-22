import { Hono } from 'hono';
import type { Context } from 'hono';
import { createLogger } from '../server/logger';
import { contractSourceService } from '../services/ContractSourceService';

const logger = createLogger('contracts-routes');
import { contractInteractionService } from '../services/ContractInteractionService';
import { getChainName } from '../config/chains';
import { setChainNameHeader } from './chain-name-header';
import { getValidatedChainId, getValidatedAddress } from '../server/validation';
import { parsePaginationParams } from '../util/validation';
import { chainEnvelope } from '../server/serialization';
import {
  createApiError,
  invalidOffsetResponse,
  readJsonBody,
  respondError,
} from '../util/api-error';
import { parseStateOverride, type StateOverride } from '../util/stateOverride';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';
import {
  detectInstalledIdes,
  getDetectedIdesInfo,
  openInIde,
  type IdeId,
} from '../services/IdeService';
import {
  CONTRACT_DIRECTORY_DEFAULT_LIMIT,
  CONTRACT_DIRECTORY_MAX_LIMIT,
  CONTRACT_DIRECTORY_MAX_OFFSET,
  listCachedContracts,
} from '../services/SearchService';

const app = new Hono();

const parseBodyStateOverride = (
  raw: unknown,
):
  | { error: ReturnType<typeof createApiError>; status: 400 }
  | { value: StateOverride | undefined } => {
  if (raw === undefined) return { value: undefined };
  const parsed = parseStateOverride(raw);
  if (!parsed.ok) {
    return {
      error: createApiError(
        400,
        'invalid_state_override',
        'stateOverride must map addresses to valid override objects',
        parsed.details,
      ),
      status: 400,
    };
  }
  const hasEntries = Object.keys(parsed.value).length > 0;
  return { value: hasEntries ? parsed.value : undefined };
};

const parseBodyValue = (raw: unknown): { ok: true; value?: bigint } | { ok: false } => {
  if (!raw) return { ok: true };
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) ? { ok: true, value: BigInt(raw) } : { ok: false };
  }
  if (typeof raw === 'string' && /^-?(0x[0-9a-fA-F]+|\d+)$/.test(raw)) {
    return { ok: true, value: BigInt(raw) };
  }
  return { ok: false };
};

const notAContextResponse = (c: Context, chainId: number, address: string) =>
  c.json(
    {
      ...createApiError(
        404,
        'not_a_contract',
        `Address ${address} is not a contract on chain ${chainId}`,
      ),
      code: 'not_a_contract',
    },
    404,
  );

const resolveTargetAbi = async (
  chainId: number,
  address: ReturnType<typeof getValidatedAddress>,
): Promise<string | undefined> => {
  const contractSource = await contractSourceService.getContractSource(chainId, address);
  if (contractSource?.isProxy && contractSource.implementationContract) {
    return contractSource.implementationContract.abi;
  }
  return contractSource?.abi;
};

type InteractionRequestBody = {
  functionName?: unknown;
  args?: unknown[];
  value?: unknown;
  from?: string;
  stateOverride?: unknown;
};

type ValidatedInteractionBody =
  | {
    ok: true;
    functionName: string;
    args: unknown[];
    value?: bigint;
    stateOverride?: StateOverride;
  }
  | { ok: false; error: ReturnType<typeof createApiError>; status: 400 };

const validateInteractionBody = (
  body: InteractionRequestBody,
  withValueAndStateOverride: boolean,
): ValidatedInteractionBody => {
  const { functionName, args = [], value, stateOverride: stateOverrideRaw } = body;

  if (!functionName || typeof functionName !== 'string') {
    return {
      ok: false,
      error: createApiError(400, 'invalid_function_name', 'Function name is required'),
      status: 400,
    };
  }

  if (!Array.isArray(args)) {
    return {
      ok: false,
      error: createApiError(400, 'invalid_args', 'Arguments must be an array'),
      status: 400,
    };
  }

  if (!withValueAndStateOverride) {
    return { ok: true, functionName, args };
  }

  const parsedValue = parseBodyValue(value);
  if (!parsedValue.ok) {
    return {
      ok: false,
      error: createApiError(
        400,
        'invalid_value',
        'value must be a 0x-hex or decimal integer quantity',
      ),
      status: 400,
    };
  }

  const override = parseBodyStateOverride(stateOverrideRaw);
  if ('error' in override) {
    return { ok: false, error: override.error, status: override.status };
  }

  return { ok: true, functionName, args, value: parsedValue.value, stateOverride: override.value };
};

type PreparedInteraction =
  | { response: Response }
  | {
    chainId: number;
    address: ReturnType<typeof getValidatedAddress>;
    parsed: {
      functionName: string;
      args: unknown[];
      value?: bigint;
      stateOverride?: StateOverride;
    };
    targetABI: string;
  };

// Prologue shared by the call routes: validated params, body validation and the target
// ABI (the implementation's, for proxies).
const prepareInteraction = async (
  c: Context,
  body: InteractionRequestBody,
  withValueAndStateOverride: boolean,
): Promise<PreparedInteraction> => {
  const chainId = getValidatedChainId(c.req.param('chainId')!);
  const address = getValidatedAddress(c.req.param('address')!);
  const parsed = validateInteractionBody(body, withValueAndStateOverride);
  if (!parsed.ok) return { response: c.json(parsed.error, parsed.status) };
  const targetABI = await resolveTargetAbi(chainId, address);
  if (!targetABI) {
    return { response: respondError(c, 400, 'abi_unavailable', 'Contract ABI not available') };
  }
  return { chainId, address, parsed, targetABI };
};

app.get('/chains/:chainId/contracts', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));

  const { offset, limit } = parsePaginationParams(c.req.query('offset'), c.req.query('limit'), {
    maxOffset: CONTRACT_DIRECTORY_MAX_OFFSET,
    maxLimit: CONTRACT_DIRECTORY_MAX_LIMIT,
    defaultLimit: CONTRACT_DIRECTORY_DEFAULT_LIMIT,
    limitOverCap: 'reject',
  });
  if (limit === null) {
    return respondError(
      c,
      400,
      'invalid_limit',
      `limit must be a positive integer no greater than ${CONTRACT_DIRECTORY_MAX_LIMIT}`,
    );
  }

  if (offset === null) {
    return invalidOffsetResponse(c);
  }

  try {
    const page = await listCachedContracts({
      chainId,
      q: c.req.query('q'),
      limit,
      offset,
    });

    c.header('X-Data-Source', 'database');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      contracts: page.contracts,
      total: page.total,
      q: page.q,
      offset: page.offset,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Contract directory API error');
    return respondError(c, 500, 'internal_error', 'Failed to list cached contracts');
  }
});

app.get('/chains/:chainId/contracts/stats', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));

  try {
    const stats = await contractSourceService.getContractStats(chainId);

    c.header('X-Data-Source', 'database');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      stats,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Contract stats API error');
    return respondError(c, 500, 'internal_error', 'Failed to get contract stats');
  }
});

app.get('/chains/:chainId/contracts/:address/source', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const contractSource = await contractSourceService.getContractSource(chainId, address);

    if (!contractSource) {
      return notAContextResponse(c, chainId, address);
    }

    c.header('X-Data-Source', 'contract-verification');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      address,
      contractSource,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Contract source API error');
    return respondError(c, 500, 'internal_error', 'Failed to get contract source');
  }
});

app.post(
  '/chains/:chainId/contracts/:address/clear-cache',
  requireAdminTokenIfConfigured,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      await contractSourceService.clearCache(chainId, address);

      return c.json({ success: true, message: 'Cache cleared' });
    } catch (error) {
      logger.error({ err: error }, 'Clear contract cache API error');
      return respondError(c, 500, 'internal_error', 'Failed to clear contract cache');
    }
  },
);

app.get('/chains/:chainId/contracts/:address/abi', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const [contractSource, contractFunctions] = await Promise.all([
      contractSourceService.getContractSource(chainId, address),
      contractSourceService.getContractFunctions(chainId, address),
    ]);

    if (!contractSource) {
      return notAContextResponse(c, chainId, address);
    }

    c.header('X-Data-Source', 'contract-verification');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      address,
      abi: contractSource.abi,
      functions: contractFunctions.functions,
      events: contractFunctions.events,
      errors: contractFunctions.errors,
      verificationStatus: contractSource.verificationStatus,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Contract ABI API error');
    return respondError(c, 500, 'internal_error', 'Failed to get contract ABI');
  }
});

app.get('/chains/:chainId/contracts/:address/functions', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const targetABI = await resolveTargetAbi(chainId, address);

    const { readFunctions, writeFunctions } = await contractInteractionService.getContractFunctions(
      chainId,
      address,
      targetABI,
    );

    setChainNameHeader(c, chainId);
    c.header('Cache-Control', 'public, max-age=300');

    const responseData = chainEnvelope(chainId, {
      address,
      readFunctions,
      writeFunctions,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Contract functions API error');
    return respondError(c, 500, 'internal_error', 'Failed to get contract functions');
  }
});

const contractReadRateLimiter = createRateLimiter({
  name: 'contracts-read',
  requestsPerMinute: 60,
  burst: 20,
});
app.post('/chains/:chainId/contracts/:address/read', contractReadRateLimiter, async c => {
  const body = await readJsonBody<InteractionRequestBody>(c);

  try {
    const prep = await prepareInteraction(c, body, false);
    if ('response' in prep) return prep.response;
    const { chainId, address, parsed, targetABI } = prep;
    const { functionName, args } = parsed;

    const result = await contractInteractionService.readContractWithABI({
      chainId,
      contractAddress: address,
      functionName,
      args,
      abi: targetABI,
    });

    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      contractAddress: address,
      functionName,
      args,
      result: result.result,
      success: result.success,
      error: result.error,
    });

    return c.json(responseData, result.success ? 200 : 400);
  } catch (error) {
    logger.error({ err: error }, 'Read contract API error');
    return respondError(c, 500, 'internal_error', 'Failed to read contract');
  }
});

const contractSimulateRateLimiter = createRateLimiter({
  name: 'contracts-simulate',
  requestsPerMinute: 60,
  burst: 20,
});
app.post('/chains/:chainId/contracts/:address/simulate', contractSimulateRateLimiter, async c => {
  const body = await readJsonBody<InteractionRequestBody>(c);

  try {
    const prep = await prepareInteraction(c, body, true);
    if ('response' in prep) return prep.response;
    const { chainId, address, parsed, targetABI } = prep;
    const { functionName, args } = parsed;

    const result = await contractInteractionService.simulateContractWithABI({
      chainId,
      contractAddress: address,
      functionName,
      args,
      value: parsed.value,
      from: body.from,
      abi: targetABI,
      stateOverride: parsed.stateOverride,
    });

    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      contractAddress: address,
      functionName,
      args,
      value: body.value,
      from: body.from,
      result: result.result,
      success: result.success,
      error: result.error,
      gasUsed: result.gasUsed?.toString(),
    });

    return c.json(responseData, result.success ? 200 : 400);
  } catch (error) {
    logger.error({ err: error }, 'Simulate contract API error');
    return respondError(c, 500, 'internal_error', 'Failed to simulate contract');
  }
});

const contractEstimateGasRateLimiter = createRateLimiter({
  name: 'contract-estimate-gas',
  requestsPerMinute: 60,
  burst: 20,
});
app.post(
  '/chains/:chainId/contracts/:address/estimate-gas',
  contractEstimateGasRateLimiter,
  async c => {
    const body = await readJsonBody<InteractionRequestBody>(c);

    try {
      const prep = await prepareInteraction(c, body, true);
      if ('response' in prep) return prep.response;
      const { chainId, address, parsed, targetABI } = prep;
      const { functionName, args } = parsed;

      const gasEstimate = await contractInteractionService.estimateContractGasWithABI({
        chainId,
        contractAddress: address,
        functionName,
        args,
        value: parsed.value,
        from: body.from,
        abi: targetABI,
        stateOverride: parsed.stateOverride,
      });

      setChainNameHeader(c, chainId);

      if (!gasEstimate) {
        return respondError(c, 400, 'gas_estimation_failed', 'Failed to estimate gas');
      }

      const responseData = chainEnvelope(chainId, {
        contractAddress: address,
        functionName,
        args,
        value: body.value,
        from: body.from,
        gasLimit: gasEstimate.gasLimit.toString(),
        gasPrice: gasEstimate.gasPrice?.toString(),
        maxFeePerGas: gasEstimate.maxFeePerGas?.toString(),
        maxPriorityFeePerGas: gasEstimate.maxPriorityFeePerGas?.toString(),
      });

      return c.json(responseData);
    } catch (error) {
      logger.error({ err: error }, 'Gas estimation API error');
      return respondError(c, 500, 'internal_error', 'Failed to estimate gas');
    }
  },
);

app.get('/chains/:chainId/contracts/:address/creation', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const creationInfo = await contractSourceService.getContractCreationInfo(chainId, address);

    c.header('X-Data-Source', 'rpc');
    setChainNameHeader(c, chainId);

    if (!creationInfo) {
      return c.json({
        chainId,
        chainName: getChainName(chainId),
        contractAddress: address,
        found: false,
        message: 'Contract creation information not found',
        timestamp: new Date().toISOString(),
      });
    }

    const responseData = chainEnvelope(chainId, {
      contractAddress: address,
      found: true,
      creation: {
        txHash: creationInfo.txHash,
        blockNumber: creationInfo.blockNumber,
        creator: creationInfo.creator,
        timestamp: creationInfo.timestamp,
        gasUsed: creationInfo.gasUsed.toString(),
        gasPrice: creationInfo.gasPrice.toString(),
      },
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Contract creation info API error');
    return respondError(c, 500, 'internal_error', 'Failed to get contract creation info');
  }
});

app.get('/chains/:chainId/contracts/:address/ides', async c => {
  const ides = getDetectedIdesInfo();

  return c.json({
    ides,
    timestamp: new Date().toISOString(),
  });
});

app.post(
  '/chains/:chainId/contracts/:address/open-in-ide',
  requireAdminTokenIfConfigured,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    const body = await readJsonBody<Record<string, unknown>>(c);

    try {
      const ide = body.ide as IdeId;

      const validIdes: IdeId[] = ['vscode', 'cursor', 'zed', 'webstorm', 'sublime'];
      if (!ide || !validIdes.includes(ide)) {
        return respondError(
          c,
          400,
          'invalid_ide',
          'Unsupported IDE. Must be one of: vscode, cursor, zed, webstorm, sublime',
        );
      }

      const installedIdes = detectInstalledIdes();
      if (!installedIdes.includes(ide)) {
        return respondError(c, 400, 'ide_not_installed', `${ide} is not installed or not in PATH`);
      }

      const contractSource = await contractSourceService.getContractSource(chainId, address);
      if (!contractSource) {
        return respondError(
          c,
          404,
          'contract_not_found',
          'Contract not found or not a contract address',
        );
      }

      const targetSource = contractSource.implementationContract ?? contractSource;
      const contractName = targetSource.name ?? `contract-${address.slice(0, 8)}`;

      const result = await openInIde(
        ide,
        contractName,
        address,
        chainId,
        targetSource.sourceCode,
        targetSource.sourceFiles,
        targetSource.compilerVersion,
        targetSource.optimizationEnabled,
        targetSource.optimizationRuns,
      );

      return c.json({
        success: true,
        directory: result.directory,
        ide,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error({ err: error }, 'Open in IDE API error');
      return respondError(c, 500, 'internal_error', 'Failed to open contract in IDE');
    }
  },
);

export default app;
