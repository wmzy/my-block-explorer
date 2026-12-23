import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { createLogger } from '../server/logger';
import { getValidatedAddress, getValidatedChainId } from '../server/validation';
import { adminTokenMatches } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';
import { compileVerifyService, CompileVerifyHttpError } from '../services/CompileVerifyService';
import { contractSourceService } from '../services/ContractSourceService';
import type { ContractSource } from '../services/ContractSourceService';
import { respondError } from '../util/api-error';
import { addressVerdict } from '../util/address';
import { errorMessage } from '../util/errorHandler';
import { isRecord } from '../util/isRecord';
import { createTtlLruCache } from '../util/ttlLruCache';

// Etherscan-compatible contract API (`?module=contract&action=…`) so `forge verify-contract
// --verifier blockscout` and `hardhat-verify --network localhost` can verify against this
// explorer. Every outcome these clients can act on is HTTP 200 + { status, message, result };
// only chain/address validation errors and unexpected failures leave that envelope.

const logger = createLogger('etherscan-routes');

const app = new Hono();

// Same bucket family as the sibling verify routes: one compiled-verification budget per client.
const contractVerifyRateLimiter = createRateLimiter({
  name: 'contract-verify',
  requestsPerMinute: 3,
  burst: 1,
});

// Verification is synchronous here, so a guid only ever means "verified"; clients still poll for
// it, so remember recent guids briefly.
const VERIFIED_GUID_TTL_MS = 15 * 60_000;
const verifiedGuids = createTtlLruCache<true>({
  ttlMs: VERIFIED_GUID_TTL_MS,
  maxEntries: 1000,
});

const MAX_CREATION_ADDRESSES = 5;
const DEFAULT_OPTIMIZER_RUNS = 200;

const VYPER_UNSUPPORTED =
  'Vyper verification is not supported by this explorer — verify with Sourcify or local compile verification.';
const SOURCE_NOT_VERIFIED = 'Contract source code not verified';
const STANDARD_JSON_FORMATS = new Set(['solidity-standard-json-input', 'solidity-standard-json']);
const VYPER_FORMATS = new Set(['vyper', 'vyper-json']);

const ok = (c: Context, result: unknown) => c.json({ status: '1', message: 'OK', result });

const notOk = (c: Context, result: string) => c.json({ status: '0', message: 'NOTOK', result });

const missingParam = (c: Context, name: string) => notOk(c, `Missing parameter: ${name}`);

type FormBody = Record<string, string | File | (string | File)[]>;

type Found<T> = { ok: true; value: T } | { ok: false; response: Response };

const firstString = (value: string | File | (string | File)[] | undefined): string | undefined => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return firstString(value[0]);
  return undefined;
};

// Clients disagree on where a field travels: forge/hardhat put module/action in the query string
// and the payload in a urlencoded or multipart body. The query string wins when both carry it.
const field = (c: Context, body: FormBody, key: string): string | undefined =>
  firstString(c.req.query(key)) ?? firstString(body[key]);

const nonEmpty = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? undefined : trimmed;
};

const required = (c: Context, body: FormBody, key: string): Found<string> => {
  const value = nonEmpty(field(c, body, key));
  return value === undefined ? { ok: false, response: missingParam(c, key) } : { ok: true, value };
};

const unwrapBraces = (text: string): string => {
  // Etherscan's multi-file convention wraps the Standard JSON in one extra brace pair.
  const trimmed = text.trim();
  return trimmed.startsWith('{{') && trimmed.endsWith('}}') ? trimmed.slice(1, -1) : trimmed;
};

const isStandardJsonShaped = (value: unknown): boolean =>
  isRecord(value) && typeof value.language === 'string' && isRecord(value.sources);

type StandardJsonResolution = { ok: true; input: unknown } | { ok: false; message: string };

const resolveStandardJsonInput = (
  codeFormat: string,
  sourceCode: string,
  singleFile: {
    contractName: string | undefined;
    optimizer: { enabled: boolean; runs: number };
    evmVersion: string | undefined;
  },
): StandardJsonResolution => {
  if (STANDARD_JSON_FORMATS.has(codeFormat)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(unwrapBraces(sourceCode));
    } catch (error) {
      return {
        ok: false,
        message: `Invalid sourceCode: ${errorMessage(error, 'not valid JSON')}`,
      };
    }
    if (!isRecord(parsed)) {
      return {
        ok: false,
        message: 'Invalid sourceCode: expected a JSON object (solc Standard JSON input)',
      };
    }
    return { ok: true, input: parsed };
  }

  if (codeFormat === '') {
    // No codeformat: JSON carrying language + sources is Standard JSON, anything else is one file.
    let parsed: unknown;
    try {
      parsed = JSON.parse(unwrapBraces(sourceCode));
    } catch {
      parsed = undefined;
    }
    if (isRecord(parsed)) {
      if (isStandardJsonShaped(parsed)) return { ok: true, input: parsed };
      return {
        ok: false,
        message:
          'Invalid sourceCode: the JSON lacks the language/sources keys of solc Standard JSON ' +
          'input; send codeformat=solidity-single-file for plain Solidity text',
      };
    }
  }

  // solidity-single-file (and any other solidity-* format): one file, settings from the form.
  const name = singleFile.contractName ?? 'Contract';
  const separator = name.indexOf(':');
  const fileName = separator === -1 ? `${name}.sol` : name.slice(0, separator);
  return {
    ok: true,
    input: {
      language: 'Solidity',
      sources: { [fileName]: { content: sourceCode } },
      settings: {
        optimizer: singleFile.optimizer,
        ...(singleFile.evmVersion !== undefined ? { evmVersion: singleFile.evmVersion } : {}),
      },
    },
  };
};

// Etherscan field → solc settings. `undefined` marks a value the client got wrong.
const parseOptimizerEnabled = (raw: string | undefined): boolean | undefined => {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === '') return false;
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  return undefined;
};

const parseRuns = (raw: string | undefined): number | undefined => {
  const normalized = (raw ?? '').trim();
  if (normalized === '') return DEFAULT_OPTIMIZER_RUNS;
  return /^\d+$/.test(normalized) ? Number(normalized) : undefined;
};

// solc's "default" target and a blank field both mean "the compiler's default".
const normalizeEvmVersion = (raw: string | undefined): string | undefined => {
  const value = nonEmpty(raw);
  return value === undefined || value.toLowerCase() === 'default' ? undefined : value;
};

const verifySourceCode = async (c: Context, chainId: number, body: FormBody): Promise<Response> => {
  if (c.req.method !== 'POST') return notOk(c, 'verifysourcecode must be POSTed');

  // Opt-in admin gate: the Etherscan `apikey` field (or the x-admin-token header) is ADMIN_TOKEN.
  const apikey = nonEmpty(field(c, body, 'apikey')) ?? c.req.header('x-admin-token');
  if (!adminTokenMatches(apikey)) return notOk(c, 'Invalid API Key');

  const rejected = await contractVerifyRateLimiter(c, async () => {});
  if (rejected) return rejected;

  const contractAddress = required(c, body, 'contractaddress');
  if (!contractAddress.ok) return contractAddress.response;
  const sourceCode = field(c, body, 'sourceCode');
  if (sourceCode === undefined || sourceCode.trim() === '') return missingParam(c, 'sourceCode');
  const compilerVersion = required(c, body, 'compilerversion');
  if (!compilerVersion.ok) return compilerVersion.response;

  const contractName = nonEmpty(field(c, body, 'contractname'));
  const codeFormat = (field(c, body, 'codeformat') ?? '').trim().toLowerCase();
  if (VYPER_FORMATS.has(codeFormat)) return notOk(c, VYPER_UNSUPPORTED);

  const rawOptimizationUsed = field(c, body, 'optimizationUsed');
  const optimizerEnabled = parseOptimizerEnabled(rawOptimizationUsed);
  if (optimizerEnabled === undefined) {
    return notOk(
      c,
      `Invalid optimizationUsed "${rawOptimizationUsed}": expected 1 or 0 (true/false)`,
    );
  }
  const rawRuns = field(c, body, 'runs');
  const runs = parseRuns(rawRuns);
  if (runs === undefined) {
    return notOk(c, `Invalid runs "${rawRuns}": expected a non-negative integer`);
  }

  const address = getValidatedAddress(contractAddress.value);
  const standardJson = resolveStandardJsonInput(codeFormat, sourceCode, {
    contractName,
    optimizer: { enabled: optimizerEnabled, runs },
    evmVersion: normalizeEvmVersion(field(c, body, 'evmversion')),
  });
  if (!standardJson.ok) return notOk(c, standardJson.message);

  let outcome;
  try {
    outcome = await compileVerifyService.verifyByCompilation(chainId, address, {
      // Etherscan-style versions carry a leading "v"; the compiler list does not.
      compilerVersion: compilerVersion.value.replace(/^v/, ''),
      standardJsonInput: standardJson.input,
      ...(contractName !== undefined ? { contractName } : {}),
    });
  } catch (error) {
    if (error instanceof CompileVerifyHttpError) return notOk(c, error.message);
    throw error;
  }

  if (!outcome.ok) {
    return notOk(c, 'message' in outcome ? outcome.message : outcome.errors.join('; '));
  }

  await contractSourceService.clearCache(chainId, address);
  await contractSourceService.saveLocalCompileVerification(chainId, address, outcome.saved);

  // Same posture as the sibling verify routes: a failed read-back is logged, the result stands.
  try {
    await contractSourceService.getContractSource(chainId, address);
  } catch (error) {
    logger.warn(
      { err: error, chainId, address },
      'Post-verification source read-back failed; the verified source was saved',
    );
  }

  const guid = randomUUID();
  verifiedGuids.set(guid, true);
  return ok(c, guid);
};

const checkVerifyStatus = (c: Context, body: FormBody): Response => {
  const guid = required(c, body, 'guid');
  if (!guid.ok) return guid.response;
  if (verifiedGuids.get(guid.value) === undefined) {
    return notOk(c, `Verification status not found for guid ${guid.value}`);
  }
  return ok(c, 'Pass - Verified');
};

type EtherscanSourceCodeRecord = {
  SourceCode: string;
  ABI: string;
  ContractName: string;
  CompilerVersion: string;
  OptimizationUsed: '0' | '1';
  Runs: string;
  ConstructorArguments: string;
  EVMVersion: string;
  Library: string;
  LicenseType: string;
  Proxy: '0' | '1';
  Implementation: string;
  SwarmSource: string;
};

type EtherscanContractCreation = {
  contractAddress: string;
  contractCreator: string;
  txHash: string;
};

// A failed lookup is an envelope, not a 500: hardhat treats any non-200 as a dead verifier.
const lookupSource = async (
  c: Context,
  chainId: number,
  address: `0x${string}`,
): Promise<Found<ContractSource | null>> => {
  try {
    return { ok: true, value: await contractSourceService.getContractSource(chainId, address) };
  } catch (error) {
    logger.warn({ err: error, chainId, address }, 'Etherscan source lookup failed');
    return {
      ok: false,
      response: notOk(
        c,
        `Unable to read the contract source: ${errorMessage(error, 'lookup failed')}`,
      ),
    };
  }
};

const isVerified = (source: ContractSource): boolean =>
  source.verificationStatus === 'verified' && source.abi.trim() !== '';

// One file travels as plain text; several travel as the Standard JSON they came from.
const etherscanSourceCode = (source: ContractSource): string => {
  const files = source.sourceFiles ?? [];
  if (files.length <= 1) return files.length === 1 ? (files[0]?.content ?? '') : source.sourceCode;
  return JSON.stringify({
    language: 'Solidity',
    sources: Object.fromEntries(files.map(file => [file.filename, file.content])),
    settings: {
      optimizer: {
        enabled: source.optimizationEnabled === true,
        runs: source.optimizationRuns ?? 0,
      },
      ...(source.evmVersion ? { evmVersion: source.evmVersion } : {}),
    },
  });
};

const toSourceCodeRecord = (source: ContractSource | null): EtherscanSourceCodeRecord => {
  if (!source || !isVerified(source)) {
    return {
      SourceCode: '',
      ABI: SOURCE_NOT_VERIFIED,
      ContractName: '',
      CompilerVersion: '',
      OptimizationUsed: '0',
      Runs: '0',
      ConstructorArguments: '',
      EVMVersion: 'Default',
      Library: '',
      LicenseType: 'None',
      Proxy: '0',
      Implementation: '',
      SwarmSource: '',
    };
  }
  const compilerVersion = source.compilerVersion?.replace(/^v/, '') ?? '';
  return {
    SourceCode: etherscanSourceCode(source),
    ABI: source.abi,
    ContractName: source.name ?? '',
    CompilerVersion: compilerVersion === '' ? '' : `v${compilerVersion}`,
    OptimizationUsed: source.optimizationEnabled === true ? '1' : '0',
    Runs: String(source.optimizationRuns ?? 0),
    ConstructorArguments: '',
    EVMVersion: source.evmVersion ?? 'Default',
    Library: '',
    LicenseType: 'None',
    Proxy: '0',
    Implementation: '',
    SwarmSource: '',
  };
};

const getSourceCode = async (c: Context, chainId: number, body: FormBody): Promise<Response> => {
  const raw = required(c, body, 'address');
  if (!raw.ok) return raw.response;
  const address = getValidatedAddress(raw.value);
  const looked = await lookupSource(c, chainId, address);
  if (!looked.ok) return looked.response;
  return ok(c, [toSourceCodeRecord(looked.value)]);
};

const getAbi = async (c: Context, chainId: number, body: FormBody): Promise<Response> => {
  const raw = required(c, body, 'address');
  if (!raw.ok) return raw.response;
  const address = getValidatedAddress(raw.value);
  const looked = await lookupSource(c, chainId, address);
  if (!looked.ok) return looked.response;
  return looked.value !== null && isVerified(looked.value)
    ? ok(c, looked.value.abi)
    : notOk(c, SOURCE_NOT_VERIFIED);
};

const getContractCreation = async (
  c: Context,
  chainId: number,
  body: FormBody,
): Promise<Response> => {
  const raw = required(c, body, 'contractaddresses');
  if (!raw.ok) return raw.response;

  const requested = raw.value
    .split(',')
    .map(candidate => candidate.trim())
    .filter(candidate => candidate !== '')
    .map(candidate => addressVerdict(candidate))
    .filter(verdict => verdict.tier === 'valid')
    .slice(0, MAX_CREATION_ADDRESSES);

  const infos = await Promise.all(
    requested.map(verdict =>
      contractSourceService.getContractCreationInfo(chainId, verdict.checksummed),
    ),
  );
  const found: EtherscanContractCreation[] = requested.flatMap((verdict, index) => {
    const info = infos[index];
    return info
      ? [
          {
            contractAddress: verdict.checksummed,
            contractCreator: info.creator,
            txHash: info.txHash,
          },
        ]
      : [];
  });

  return found.length === 0
    ? notOk(c, `Unable to locate ContractCode at ${raw.value}`)
    : ok(c, found);
};

const dispatch = async (c: Context, chainIdParam: string): Promise<Response> => {
  let body: FormBody = {};
  if (c.req.method === 'POST') {
    try {
      body = await c.req.parseBody();
    } catch (error) {
      return notOk(
        c,
        `Unable to parse the request body: ${errorMessage(error, 'invalid form data')}`,
      );
    }
  }

  const moduleName = nonEmpty(field(c, body, 'module'));
  const action = nonEmpty(field(c, body, 'action'));
  if (moduleName === undefined) return missingParam(c, 'module');
  if (action === undefined) return missingParam(c, 'action');
  if (moduleName !== 'contract') return notOk(c, `Unknown action: ${moduleName}.${action}`);

  const chainId = getValidatedChainId(chainIdParam);

  switch (action) {
    case 'verifysourcecode':
      return verifySourceCode(c, chainId, body);
    case 'checkverifystatus':
      return checkVerifyStatus(c, body);
    case 'getsourcecode':
      return getSourceCode(c, chainId, body);
    case 'getabi':
      return getAbi(c, chainId, body);
    case 'getcontractcreation':
      return getContractCreation(c, chainId, body);
    default:
      return notOk(c, `Unknown action: ${moduleName}.${action}`);
  }
};

const handle = async (c: Context, chainIdParam: string): Promise<Response> => {
  try {
    return await dispatch(c, chainIdParam);
  } catch (error) {
    // Chain/address validation throws HTTPException; the app's onError renders the usual 400.
    if (error instanceof HTTPException) throw error;
    logger.error({ err: error, path: c.req.path }, 'Etherscan-compatible request failed');
    return respondError(c, 500, 'internal_error', 'Etherscan-compatible request failed');
  }
};

// No app.use here on purpose: a sub-app '*' middleware is hoisted onto every /api sibling.
app.get('/chains/:chainId/etherscan', c => handle(c, c.req.param('chainId')));
app.post('/chains/:chainId/etherscan', c => handle(c, c.req.param('chainId')));

export default app;
