import { createLogger } from '../server/logger';
import { errorMessage } from '../util/errorHandler';
import { isRecord } from '../util/isRecord';
import type { Address } from 'viem';

const logger = createLogger('contract-verify-service');

const DEFAULT_SOURCIFY_SERVER_URL = 'https://sourcify.dev/server';
const VERIFY_TIMEOUT_MS = 30_000;
const POLL_INITIAL_DELAY_MS = 750;
const POLL_DELAY_GROWTH = 1.5;
const POLL_MAX_DELAY_MS = 3_000;

const MAX_VERIFY_FILES = 50;
const MAX_VERIFY_TOTAL_BYTES = 2 * 1024 * 1024;
const METADATA_FILE_NAME = 'metadata.json';

export class SourcifyUnreachableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourcifyUnreachableError';
  }
}

type SourcifyVerifyOutcome =
  | { ok: true; status: 'perfect' | 'partial' }
  | { ok: false; kind: 'unsupported_chain'; message: string }
  | { ok: false; kind: 'rejected'; message: string };

type VerificationFilesValidation =
  { ok: true; files: Record<string, string> } | { ok: false; message: string };

export function validateVerificationFiles(files: unknown): VerificationFilesValidation {
  if (!isRecord(files)) {
    return {
      ok: false,
      message: 'files must be an object mapping file names to their string contents',
    };
  }
  if (Object.keys(files).length === 0) {
    return { ok: false, message: 'files must not be empty' };
  }
  if (!(METADATA_FILE_NAME in files)) {
    return { ok: false, message: `${METADATA_FILE_NAME} is required` };
  }
  let totalBytes = 0;
  for (const [name, content] of Object.entries(files)) {
    if (typeof content !== 'string') {
      return { ok: false, message: `file "${name}" must be a string` };
    }
    totalBytes += Buffer.byteLength(content, 'utf8');
  }
  if (Object.keys(files).length > MAX_VERIFY_FILES) {
    return {
      ok: false,
      message: `Too many files (${Object.keys(files).length}); the limit is ${MAX_VERIFY_FILES}`,
    };
  }
  if (totalBytes > MAX_VERIFY_TOTAL_BYTES) {
    return {
      ok: false,
      message: `Files total ${(totalBytes / 1024 / 1024).toFixed(2)} MB; the limit is 2 MB (${MAX_VERIFY_TOTAL_BYTES} bytes)`,
    };
  }
  return { ok: true, files: files as Record<string, string> };
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error('aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

const errorField = (error: unknown, field: 'name' | 'message'): string => {
  if (typeof error === 'object' && error !== null && field in error) {
    const value = (error as Record<string, unknown>)[field];
    if (typeof value === 'string') return value;
  }
  return '';
};

class ContractVerifyService {
  async submitVerification(
    chainId: number,
    address: Address,
    files: Record<string, string>,
  ): Promise<SourcifyVerifyOutcome> {
    const bundle = validateVerificationFiles(files);
    if (!bundle.ok) return { ok: false, kind: 'rejected', message: bundle.message };

    let metadata: unknown;
    try {
      metadata = JSON.parse(files[METADATA_FILE_NAME]);
    } catch (error) {
      return {
        ok: false,
        kind: 'rejected',
        message: `${METADATA_FILE_NAME} is not valid JSON: ${errorMessage(error)}`,
      };
    }
    const sources: Record<string, string> = {};
    for (const [name, content] of Object.entries(files)) {
      if (name !== METADATA_FILE_NAME) sources[name] = content;
    }

    const signal = AbortSignal.timeout(VERIFY_TIMEOUT_MS);
    const submitUrl = `${this.serverBaseUrl()}/v2/verify/metadata/${chainId}/${address}`;
    try {
      const response = await fetch(submitUrl, {
        method: 'POST',
        headers: { 'accept': 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ sources, metadata }),
        signal,
      });
      if (!response.ok) return await this.mapErrorResponse(response);

      const payload: unknown = await response.json();
      const verificationId =
        isRecord(payload) && typeof payload.verificationId === 'string'
          ? payload.verificationId
          : null;
      if (!verificationId) {
        throw new SourcifyUnreachableError(
          'Sourcify accepted the submission but answered without a verificationId',
        );
      }
      logger.info({ chainId, address, verificationId }, 'Sourcify verification job submitted');
      return await this.awaitJobResult(verificationId, signal);
    } catch (error) {
      throw this.toUnreachable(error, 'submitting the verification');
    }
  }

  private async awaitJobResult(
    verificationId: string,
    signal: AbortSignal,
  ): Promise<SourcifyVerifyOutcome> {
    const statusUrl = `${this.serverBaseUrl()}/v2/verify/${verificationId}`;
    let delay = POLL_INITIAL_DELAY_MS;
    for (;;) {
      await sleep(delay, signal);
      delay = Math.min(Math.round(delay * POLL_DELAY_GROWTH), POLL_MAX_DELAY_MS);

      const response = await fetch(statusUrl, {
        headers: { accept: 'application/json' },
        signal,
      });
      if (!response.ok) return await this.mapErrorResponse(response);

      const job: unknown = await response.json();
      if (!isRecord(job) || job.isJobCompleted !== true) continue;

      const jobError = isRecord(job.error) ? job.error : null;
      if (jobError) {
        const code = typeof jobError.customCode === 'string' ? jobError.customCode : '';
        const message =
          typeof jobError.message === 'string' && jobError.message.trim() !== ''
            ? jobError.message
            : 'Sourcify reported a verification error';
        if (this.isUnsupportedChain(code, message)) {
          return { ok: false, kind: 'unsupported_chain', message };
        }
        return { ok: false, kind: 'rejected', message };
      }

      const contract = isRecord(job.contract) ? job.contract : null;
      const match = contract !== null && typeof contract.match === 'string' ? contract.match : '';
      if (match === 'exact_match') return { ok: true, status: 'perfect' };
      if (match === 'match') return { ok: true, status: 'partial' };
      return {
        ok: false,
        kind: 'rejected',
        message: 'Sourcify finished the verification without reporting a match',
      };
    }
  }

  private async mapErrorResponse(response: Response): Promise<SourcifyVerifyOutcome> {
    if (response.status >= 500) {
      throw new SourcifyUnreachableError(`Sourcify server error (HTTP ${response.status})`);
    }
    const body: unknown = await response.json().catch(() => null);
    const code = isRecord(body) && typeof body.customCode === 'string' ? body.customCode : '';
    const message =
      isRecord(body) && typeof body.message === 'string' && body.message.trim() !== ''
        ? body.message
        : `Sourcify rejected the request (HTTP ${response.status})`;
    if (this.isUnsupportedChain(code, message)) {
      return { ok: false, kind: 'unsupported_chain', message };
    }
    return { ok: false, kind: 'rejected', message };
  }

  private isUnsupportedChain(code: string, message: string): boolean {
    const haystack = `${code} ${message}`.toLowerCase();
    if (haystack.includes('unknown-chain')) return true;
    if (haystack.includes('unsupported') && haystack.includes('chain')) return true;
    return haystack.includes('chain') && haystack.includes('not supported');
  }

  private toUnreachable(error: unknown, phase: string): SourcifyUnreachableError {
    if (error instanceof SourcifyUnreachableError) return error;
    const name = errorField(error, 'name');
    const message = errorField(error, 'message');
    const aborted =
      name === 'TimeoutError' || name === 'AbortError' || /abort|timed out/i.test(message);
    if (aborted) {
      return new SourcifyUnreachableError(
        `Sourcify did not finish within ${VERIFY_TIMEOUT_MS / 1000}s while ${phase} — the job may still complete there; retry, or Force Refresh later`,
      );
    }
    const detail = message !== '' ? message : String(error);
    return new SourcifyUnreachableError(
      `Could not reach the Sourcify server while ${phase}: ${detail}`,
    );
  }

  private serverBaseUrl(): string {
    const raw = process.env.SOURCIFY_SERVER_URL?.trim();
    if (!raw) return DEFAULT_SOURCIFY_SERVER_URL;
    return raw.replace(/\/+$/, '');
  }
}

export const contractVerifyService = new ContractVerifyService();
