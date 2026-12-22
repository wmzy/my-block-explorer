import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { getValidatedAddress, getValidatedChainId } from '../server/validation';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';
import {
  contractVerifyService,
  SourcifyUnreachableError,
  validateVerificationFiles,
} from '../services/ContractVerifyService';
import { compileVerifyService, CompileVerifyHttpError } from '../services/CompileVerifyService';
import { contractSourceService } from '../services/ContractSourceService';
import { readJsonBody, respondError } from '../util/api-error';
import { isRecord } from '../util/isRecord';
import { safeJsonResponse } from '../server/serialization';

const logger = createLogger('verify-routes');

const app = new Hono();

const contractVerifyRateLimiter = createRateLimiter({
  name: 'contract-verify',
  requestsPerMinute: 3,
  burst: 1,
});

// Re-reads the source after a verification write; a failed read-back is logged and the
// verification's own success response stands.
const readBackSource = async (chainId: number, address: `0x${string}`, failureMessage: string) => {
  try {
    return await contractSourceService.getContractSource(chainId, address);
  } catch (error) {
    logger.warn({ err: error, chainId, address }, failureMessage);
    return null;
  }
};

app.post(
  '/chains/:chainId/contracts/:address/verify',
  requireAdminTokenIfConfigured,
  contractVerifyRateLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    const body = await readJsonBody(c);
    const validation = validateVerificationFiles(isRecord(body) ? body.files : undefined);
    if (!validation.ok) {
      return respondError(c, 400, 'invalid_files', validation.message);
    }

    let outcome;
    try {
      outcome = await contractVerifyService.submitVerification(chainId, address, validation.files);
    } catch (error) {
      if (error instanceof SourcifyUnreachableError) {
        return respondError(c, 502, 'sourcify_unreachable', error.message);
      }
      logger.error({ err: error, chainId, address }, 'Contract verification submission failed');
      return respondError(c, 500, 'verification_failed', 'Contract verification failed');
    }

    if (!outcome.ok) {
      return c.json({ verified: false, kind: outcome.kind, message: outcome.message });
    }

    await contractSourceService.clearCache(chainId, address);

    const fresh = await readBackSource(
      chainId,
      address,
      'Post-verification source refresh failed; verification itself succeeded',
    );
    const verificationStatus = fresh?.verificationStatus;

    return c.json({
      verified: true,
      status: outcome.status,
      ...(verificationStatus !== undefined ? { verificationStatus } : {}),
    });
  },
);

app.post(
  '/chains/:chainId/contracts/:address/verify/manual',
  requireAdminTokenIfConfigured,
  contractVerifyRateLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    const body = await readJsonBody(c);

    const record = isRecord(body) ? body : {};
    const abi = typeof record.abi === 'string' ? record.abi : undefined;
    const sourceCode = typeof record.sourceCode === 'string' ? record.sourceCode : undefined;
    const name = typeof record.name === 'string' ? record.name : undefined;

    if (abi === undefined || abi.trim() === '') {
      return respondError(
        c,
        400,
        'missing_fields',
        'abi is required and must be a non-empty string',
      );
    }
    if (
      (record.sourceCode !== undefined && sourceCode === undefined) ||
      (record.name !== undefined && name === undefined)
    ) {
      return respondError(
        c,
        400,
        'missing_fields',
        'sourceCode and name must be strings when present',
      );
    }
    let parsedAbi: unknown;
    try {
      parsedAbi = JSON.parse(abi);
    } catch {
      parsedAbi = null;
    }
    if (!Array.isArray(parsedAbi) || parsedAbi.length === 0) {
      return respondError(
        c,
        400,
        'invalid_abi',
        'abi must be valid JSON parsing to a non-empty array',
      );
    }

    try {
      await contractSourceService.saveManualVerification(chainId, address, {
        abi,
        ...(sourceCode !== undefined ? { sourceCode } : {}),
        ...(name !== undefined ? { name } : {}),
      });
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Manual verification save failed');
      return respondError(
        c,
        500,
        'verification_failed',
        'Failed to save manual verification',
      );
    }

    const fresh = await readBackSource(
      chainId,
      address,
      'Post-manual-verification source read-back failed; the mark itself was saved',
    );

    return c.json(
      safeJsonResponse({
        verified: true,
        verificationSource: 'manual',
        ...(fresh ? { verificationStatus: fresh.verificationStatus, contractSource: fresh } : {}),
      }),
    );
  },
);

app.delete(
  '/chains/:chainId/contracts/:address/verify/manual',
  requireAdminTokenIfConfigured,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    let deleted: boolean;
    try {
      deleted = await contractSourceService.deleteManualVerification(chainId, address);
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Manual verification delete failed');
      return respondError(
        c,
        500,
        'verification_failed',
        'Failed to delete manual verification',
      );
    }

    if (!deleted) {
      return respondError(
        c,
        404,
        'not_found',
        'No manual verification mark exists for this contract',
      );
    }

    return c.json({ success: true, message: 'Manual verification mark removed' });
  },
);

app.get('/chains/:chainId/contracts/:address/verify/compilers', async c => {
  try {
    const list = await compileVerifyService.listCompilerVersions();
    return c.json(list);
  } catch (error) {
    logger.error({ err: error }, 'Compiler list fetch failed');
    return respondError(c, 502, 'compilers_unavailable', 'Failed to load the compiler list');
  }
});

app.post(
  '/chains/:chainId/contracts/:address/verify/compile',
  requireAdminTokenIfConfigured,
  contractVerifyRateLimiter,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    const body = await readJsonBody(c);
    const record = isRecord(body) ? body : {};

    let outcome;
    try {
      outcome = await compileVerifyService.verifyByCompilation(chainId, address, {
        compilerVersion: record.compilerVersion,
        standardJsonInput: record.standardJsonInput,
        ...(record.contractName !== undefined ? { contractName: record.contractName } : {}),
      });
    } catch (error) {
      if (error instanceof CompileVerifyHttpError) {
        return c.json(
          {
            error: error.code,
            message: error.message,
            ...(error.details ?? {}),
          },
          error.status,
        );
      }
      logger.error({ err: error, chainId, address }, 'Compile verification failed');
      return respondError(c, 500, 'verification_failed', 'Compile verification failed');
    }

    if (!outcome.ok) {
      return c.json({
        verified: false,
        kind: outcome.kind,
        ...('message' in outcome ? { message: outcome.message } : {}),
        ...('errors' in outcome ? { errors: outcome.errors } : {}),
        ...('comparison' in outcome ? { comparison: outcome.comparison } : {}),
      });
    }

    try {
      await contractSourceService.clearCache(chainId, address);
      await contractSourceService.saveLocalCompileVerification(chainId, address, outcome.saved);
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Compile verification save failed');
      return respondError(c, 500, 'verification_failed', 'Failed to save the verified source');
    }

    const fresh = await readBackSource(
      chainId,
      address,
      'Post-compile-verification source read-back failed; the verified source was saved',
    );

    return c.json(
      safeJsonResponse({
        verified: true,
        tier: outcome.tier,
        contractName: outcome.contractName,
        compilerVersion: outcome.compilerVersion,
        comparison: outcome.comparison,
        warnings: outcome.warnings,
        ...(fresh ? { verificationStatus: fresh.verificationStatus, contractSource: fresh } : {}),
      }),
    );
  },
);

export default app;
