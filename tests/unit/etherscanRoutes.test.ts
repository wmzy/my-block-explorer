import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';

const mocks = vi.hoisted(() => ({
  clearCache: vi.fn(),
  getContractSource: vi.fn(),
  saveManualVerification: vi.fn(),
  deleteManualVerification: vi.fn(),
  saveLocalCompileVerification: vi.fn(),
  getContractCreationInfo: vi.fn(),
  listCompilerVersions: vi.fn(),
  verifyByCompilation: vi.fn(),
  limiterConfigs: [] as unknown[][],
  limiter: vi.fn(),
}));

vi.mock('@/services/ContractSourceService', () => ({
  contractSourceService: {
    clearCache: mocks.clearCache,
    getContractSource: mocks.getContractSource,
    saveManualVerification: mocks.saveManualVerification,
    deleteManualVerification: mocks.deleteManualVerification,
    saveLocalCompileVerification: mocks.saveLocalCompileVerification,
    getContractCreationInfo: mocks.getContractCreationInfo,
  },
}));

vi.mock('@/services/CompileVerifyService', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/CompileVerifyService')>();
  return {
    ...actual,
    compileVerifyService: {
      listCompilerVersions: mocks.listCompilerVersions,
      verifyByCompilation: mocks.verifyByCompilation,
    },
  };
});

vi.mock('@/middleware/rate-limit', () => ({
  createRateLimiter: (...args: unknown[]) => {
    // Recorded in a plain array: call history on a hoisted vi.fn() does not survive collection.
    mocks.limiterConfigs.push(args);
    return mocks.limiter;
  },
}));

import etherscanRoutes from '@/routes/etherscan';
import { CompileVerifyHttpError } from '@/services/CompileVerifyService';

const app = new Hono();
app.route('/', etherscanRoutes);

const PATH = '/chains/1/etherscan';
const ADDRESS = '0x1111111111111111111111111111111111111111';

const VERIFY_QUERY = { module: 'contract', action: 'verifysourcecode' };

const ABI_STRING = '[{"type":"function","name":"store","inputs":[],"outputs":[]}]';

const standardJson = () => ({
  language: 'Solidity',
  sources: { 'contracts/Storage.sol': { content: 'contract Storage {}' } },
  settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris' },
});

const verifyFields = (): Record<string, string> => ({
  contractaddress: ADDRESS,
  sourceCode: JSON.stringify(standardJson()),
  codeformat: 'solidity-standard-json-input',
  contractname: 'Storage.sol:Storage',
  compilerversion: '0.8.37+commit.f401782d',
});

const savedPayload = () => ({
  name: 'Storage',
  abi: ABI_STRING,
  sourceFiles: [{ filename: 'Storage.sol', content: 'contract Storage {}' }],
  sourceCode: 'contract Storage {}',
  compilerVersion: '0.8.37+commit.f401782d',
});

const successOutcome = () => ({
  ok: true as const,
  tier: 'exact' as const,
  contractName: 'Storage.sol:Storage',
  compilerVersion: '0.8.37+commit.f401782d',
  comparison: {
    tier: 'exact',
    onChainRawBytes: 71,
    compiledRawBytes: 71,
    onChainBytes: 18,
    compiledBytes: 18,
  },
  warnings: [],
  saved: savedPayload(),
});

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const getQuery = (query: Record<string, string>) =>
  app.request(`${PATH}?${new URLSearchParams(query).toString()}`);

const postForm = (
  query: Record<string, string>,
  fields: Record<string, string>,
  headers: Record<string, string> = {},
) =>
  app.request(`${PATH}?${new URLSearchParams(query).toString()}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(fields).toString(),
  });

const postMultipart = (
  query: Record<string, string>,
  fields: Record<string, string>,
  headers: Record<string, string> = {},
) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return app.request(`${PATH}?${new URLSearchParams(query).toString()}`, {
    method: 'POST',
    headers,
    body: form,
  });
};

type Envelope = { status: string; message: string; result: unknown };

const envelopeOf = async (res: Response): Promise<Envelope> => (await res.json()) as Envelope;

beforeEach(() => {
  delete process.env.ADMIN_TOKEN;
  mocks.clearCache.mockReset();
  mocks.clearCache.mockResolvedValue(undefined);
  mocks.getContractSource.mockReset();
  mocks.getContractSource.mockResolvedValue(null);
  mocks.saveManualVerification.mockReset();
  mocks.deleteManualVerification.mockReset();
  mocks.saveLocalCompileVerification.mockReset();
  mocks.saveLocalCompileVerification.mockResolvedValue(undefined);
  mocks.getContractCreationInfo.mockReset();
  mocks.getContractCreationInfo.mockResolvedValue(null);
  mocks.listCompilerVersions.mockReset();
  mocks.verifyByCompilation.mockReset();
  mocks.verifyByCompilation.mockResolvedValue(successOutcome());
  mocks.limiter.mockReset();
  mocks.limiter.mockImplementation(async (_c: unknown, next: () => Promise<void>) => next());
});

afterEach(() => {
  delete process.env.ADMIN_TOKEN;
});

describe('module=contract&action=verifysourcecode', () => {
  it('verifies Standard JSON, persists, answers with a guid, and checkverifystatus then passes', async () => {
    const res = await postForm(VERIFY_QUERY, verifyFields());

    expect(res.status).toBe(200);
    const body = await envelopeOf(res);
    expect(body.status).toBe('1');
    expect(body.message).toBe('OK');
    expect(body.result).toMatch(GUID_RE);

    expect(mocks.verifyByCompilation).toHaveBeenCalledWith(1, ADDRESS, {
      compilerVersion: '0.8.37+commit.f401782d',
      standardJsonInput: standardJson(),
      contractName: 'Storage.sol:Storage',
    });
    expect(mocks.clearCache).toHaveBeenCalledWith(1, ADDRESS);
    expect(mocks.saveLocalCompileVerification).toHaveBeenCalledWith(1, ADDRESS, savedPayload());
    expect(mocks.getContractSource).toHaveBeenCalledWith(1, ADDRESS);

    const status = await getQuery({
      module: 'contract',
      action: 'checkverifystatus',
      guid: String(body.result),
    });
    expect(status.status).toBe(200);
    expect(await envelopeOf(status)).toEqual({
      status: '1',
      message: 'OK',
      result: 'Pass - Verified',
    });
  });

  it('builds Standard JSON from a single file and strips the leading v from the compiler version', async () => {
    const res = await postForm(VERIFY_QUERY, {
      contractaddress: ADDRESS,
      sourceCode: 'contract Storage {}',
      codeformat: 'solidity-single-file',
      contractname: 'Storage.sol:Storage',
      compilerversion: 'v0.8.37+commit.f401782d',
      optimizationUsed: '1',
      runs: '300',
      evmversion: 'paris',
      licenseType: '3',
      constructorArguements: '0000000000000000000000000000000000000000000000000000000000000001',
    });

    expect(res.status).toBe(200);
    expect((await envelopeOf(res)).status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledWith(1, ADDRESS, {
      compilerVersion: '0.8.37+commit.f401782d',
      standardJsonInput: {
        language: 'Solidity',
        sources: { 'Storage.sol': { content: 'contract Storage {}' } },
        settings: { optimizer: { enabled: true, runs: 300 }, evmVersion: 'paris' },
      },
      contractName: 'Storage.sol:Storage',
    });
  });

  it('defaults the optimizer, derives the file name and drops a default evmversion', async () => {
    const res = await postForm(VERIFY_QUERY, {
      contractaddress: ADDRESS,
      sourceCode: 'contract Storage {}',
      codeformat: 'solidity-single-file',
      contractname: 'Storage',
      compilerversion: '0.8.37',
      evmversion: 'default',
    });

    expect((await envelopeOf(res)).status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledWith(1, ADDRESS, {
      compilerVersion: '0.8.37',
      standardJsonInput: {
        language: 'Solidity',
        sources: { 'Storage.sol': { content: 'contract Storage {}' } },
        settings: { optimizer: { enabled: false, runs: 200 } },
      },
      contractName: 'Storage',
    });
  });

  it('sniffs Standard JSON when codeformat is absent', async () => {
    const res = await postForm(VERIFY_QUERY, {
      contractaddress: ADDRESS,
      sourceCode: JSON.stringify(standardJson()),
      contractname: 'Storage.sol:Storage',
      compilerversion: '0.8.37+commit.f401782d',
    });

    expect((await envelopeOf(res)).status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledWith(1, ADDRESS, {
      compilerVersion: '0.8.37+commit.f401782d',
      standardJsonInput: standardJson(),
      contractName: 'Storage.sol:Storage',
    });
  });

  it('unwraps the double-brace Etherscan multi-file convention', async () => {
    const res = await postForm(VERIFY_QUERY, {
      ...verifyFields(),
      // Etherscan's multi-file convention: one extra brace pair around the JSON object.
      sourceCode: `{${JSON.stringify(standardJson())}}`,
    });

    expect((await envelopeOf(res)).status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledWith(1, ADDRESS, {
      compilerVersion: '0.8.37+commit.f401782d',
      standardJsonInput: standardJson(),
      contractName: 'Storage.sol:Storage',
    });
  });

  it('rejects a JSON object without language/sources when codeformat is absent', async () => {
    const res = await postForm(VERIFY_QUERY, {
      ...verifyFields(),
      codeformat: '',
      sourceCode: '{"compiler":{"version":"0.8.37"}}',
    });

    const body = await envelopeOf(res);
    expect(body.status).toBe('0');
    expect(String(body.result)).toContain('language/sources');
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();
  });

  it('accepts a multipart/form-data body (hardhat style)', async () => {
    const res = await postMultipart(VERIFY_QUERY, verifyFields());

    expect(res.status).toBe(200);
    expect((await envelopeOf(res)).status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledTimes(1);
  });

  it('accepts module and action carried in the body instead of the query', async () => {
    const res = await postForm({}, { ...VERIFY_QUERY, ...verifyFields() });

    expect((await envelopeOf(res)).status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledTimes(1);
  });

  it('lets the query string win when both query and body carry a field', async () => {
    const res = await postForm(
      { ...VERIFY_QUERY, compilerversion: '0.8.20+commit.a1b79de6' },
      verifyFields(),
    );

    expect((await envelopeOf(res)).status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledWith(
      1,
      ADDRESS,
      expect.objectContaining({ compilerVersion: '0.8.20+commit.a1b79de6' }),
    );
  });

  it('answers a bytecode mismatch with a NOTOK envelope and persists nothing', async () => {
    mocks.verifyByCompilation.mockResolvedValue({
      ok: false,
      kind: 'mismatch',
      message: 'Runtime bytecode does not match the deployed contract',
      comparison: { tier: 'mismatch', firstDiffByteOffset: 3 },
      warnings: [],
    });

    const res = await postForm(VERIFY_QUERY, verifyFields());

    expect(res.status).toBe(200);
    expect(await envelopeOf(res)).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Runtime bytecode does not match the deployed contract',
    });
    expect(mocks.clearCache).not.toHaveBeenCalled();
    expect(mocks.saveLocalCompileVerification).not.toHaveBeenCalled();
  });

  it('joins compiler errors into the NOTOK result', async () => {
    mocks.verifyByCompilation.mockResolvedValue({
      ok: false,
      kind: 'compile_error',
      errors: ['ParserError: Expected pragma', 'TypeError: Identifier not found'],
    });

    const body = await envelopeOf(await postForm(VERIFY_QUERY, verifyFields()));

    expect(body.status).toBe('0');
    expect(body.result).toBe('ParserError: Expected pragma; TypeError: Identifier not found');
    expect(mocks.saveLocalCompileVerification).not.toHaveBeenCalled();
  });

  it('maps a CompileVerifyHttpError to NOTOK with its message', async () => {
    mocks.verifyByCompilation.mockRejectedValue(
      new CompileVerifyHttpError(
        400,
        'invalid_input',
        'Unknown compiler version "0.8.99" — use one from GET .../verify/compilers',
      ),
    );

    const res = await postForm(VERIFY_QUERY, { ...verifyFields(), compilerversion: '0.8.99' });

    expect(res.status).toBe(200);
    expect(await envelopeOf(res)).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Unknown compiler version "0.8.99" — use one from GET .../verify/compilers',
    });
  });

  it('turns an unexpected compile failure into a 500 JSON error', async () => {
    mocks.verifyByCompilation.mockRejectedValue(new Error('boom'));

    const res = await postForm(VERIFY_QUERY, verifyFields());

    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('internal_error');
    expect(mocks.saveLocalCompileVerification).not.toHaveBeenCalled();
  });

  it('rejects vyper sources without calling the compiler', async () => {
    for (const codeformat of ['vyper', 'vyper-json']) {
      const body = await envelopeOf(
        await postForm({ ...VERIFY_QUERY }, { ...verifyFields(), codeformat }),
      );
      expect(body.status).toBe('0');
      expect(String(body.result)).toContain('Vyper verification is not supported');
    }
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();
  });

  it('rejects malformed Standard JSON sourceCode', async () => {
    const notJson = await envelopeOf(
      await postForm(VERIFY_QUERY, { ...verifyFields(), sourceCode: 'contract Storage {' }),
    );
    expect(notJson.status).toBe('0');
    expect(String(notJson.result)).toMatch(/^Invalid sourceCode:/);

    const notObject = await envelopeOf(
      await postForm(VERIFY_QUERY, { ...verifyFields(), sourceCode: '[1, 2, 3]' }),
    );
    expect(notObject.status).toBe('0');
    expect(String(notObject.result)).toContain('expected a JSON object');
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();
  });

  it('names the missing required field', async () => {
    const cases: Array<[Record<string, string>, string]> = [
      [{ ...verifyFields(), contractaddress: '' }, 'Missing parameter: contractaddress'],
      [{ ...verifyFields(), sourceCode: '' }, 'Missing parameter: sourceCode'],
      [{ ...verifyFields(), compilerversion: '  ' }, 'Missing parameter: compilerversion'],
      [
        { ...verifyFields(), contractaddress: undefined as unknown as string },
        'Missing parameter: contractaddress',
      ],
    ];
    for (const [fields, expected] of cases) {
      const cleaned = Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      );
      const body = await envelopeOf(await postForm(VERIFY_QUERY, cleaned));
      expect(body).toEqual({ status: '0', message: 'NOTOK', result: expected });
    }
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();

    const badOptimizer = await envelopeOf(
      await postForm(VERIFY_QUERY, { ...verifyFields(), optimizationUsed: 'yes' }),
    );
    expect(badOptimizer.status).toBe('0');
    expect(String(badOptimizer.result)).toContain('Invalid optimizationUsed');

    const badRuns = await envelopeOf(
      await postForm(VERIFY_QUERY, { ...verifyFields(), runs: '-1' }),
    );
    expect(badRuns.status).toBe('0');
    expect(String(badRuns.result)).toContain('Invalid runs');
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();
  });

  it('rejects a GET carrying the verification action', async () => {
    const res = await getQuery({ ...VERIFY_QUERY, ...verifyFields() });

    expect(res.status).toBe(200);
    expect(await envelopeOf(res)).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'verifysourcecode must be POSTed',
    });
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();
    expect(mocks.limiter).not.toHaveBeenCalled();
  });
});

describe('admin gate (apikey maps to ADMIN_TOKEN)', () => {
  it('lets requests through without a key while ADMIN_TOKEN is unset', async () => {
    const body = await envelopeOf(await postForm(VERIFY_QUERY, verifyFields()));

    expect(body.status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledTimes(1);
  });

  it('answers Invalid API Key for a wrong apikey without compiling, saving or throttling', async () => {
    process.env.ADMIN_TOKEN = 'secret';

    const res = await postForm(VERIFY_QUERY, { ...verifyFields(), apikey: 'wrong' });

    expect(res.status).toBe(200);
    expect(await envelopeOf(res)).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Invalid API Key',
    });
    expect(mocks.limiter).not.toHaveBeenCalled();
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();
    expect(mocks.clearCache).not.toHaveBeenCalled();
    expect(mocks.saveLocalCompileVerification).not.toHaveBeenCalled();
  });

  it('answers Invalid API Key when ADMIN_TOKEN is set and no key is supplied', async () => {
    process.env.ADMIN_TOKEN = 'secret';

    const body = await envelopeOf(await postForm(VERIFY_QUERY, verifyFields()));

    expect(body).toEqual({ status: '0', message: 'NOTOK', result: 'Invalid API Key' });
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();
  });

  it('passes with the matching apikey in the body', async () => {
    process.env.ADMIN_TOKEN = 'secret';

    const body = await envelopeOf(
      await postForm(VERIFY_QUERY, { ...verifyFields(), apikey: 'secret' }),
    );

    expect(body.status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledTimes(1);
  });

  it('passes with the matching apikey in the query string', async () => {
    process.env.ADMIN_TOKEN = 'secret';

    const body = await envelopeOf(
      await postForm({ ...VERIFY_QUERY, apikey: 'secret' }, verifyFields()),
    );

    expect(body.status).toBe('1');
  });

  it('passes with the x-admin-token header when no apikey field is sent', async () => {
    process.env.ADMIN_TOKEN = 'secret';

    const body = await envelopeOf(
      await postForm(VERIFY_QUERY, verifyFields(), { 'x-admin-token': 'secret' }),
    );

    expect(body.status).toBe('1');
    expect(mocks.verifyByCompilation).toHaveBeenCalledTimes(1);
  });
});

describe('rate limiting', () => {
  it('registers the shared contract-verify limiter and invokes it only for verifysourcecode', async () => {
    expect(mocks.limiterConfigs).toEqual([
      [{ name: 'contract-verify', requestsPerMinute: 3, burst: 1 }],
    ]);

    await postForm(VERIFY_QUERY, verifyFields());
    expect(mocks.limiter).toHaveBeenCalledTimes(1);

    mocks.getContractSource.mockResolvedValue(null);
    await getQuery({ module: 'contract', action: 'getsourcecode', address: ADDRESS });
    await getQuery({ module: 'contract', action: 'getabi', address: ADDRESS });
    await getQuery({
      module: 'contract',
      action: 'getcontractcreation',
      contractaddresses: ADDRESS,
    });
    await getQuery({ module: 'contract', action: 'checkverifystatus', guid: 'unknown' });

    expect(mocks.limiter).toHaveBeenCalledTimes(1);
  });

  it('returns the limiter rejection response when throttled', async () => {
    mocks.limiter.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ error: 'rate_limited' }), {
          status: 429,
          headers: { 'content-type': 'application/json' },
        }),
    );

    const res = await postForm(VERIFY_QUERY, verifyFields());

    expect(res.status).toBe(429);
    expect(mocks.verifyByCompilation).not.toHaveBeenCalled();
  });
});

describe('module=contract&action=checkverifystatus', () => {
  it('answers NOTOK for an unknown guid', async () => {
    const body = await envelopeOf(
      await getQuery({ module: 'contract', action: 'checkverifystatus', guid: 'deadbeef' }),
    );

    expect(body).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Verification status not found for guid deadbeef',
    });
  });

  it('names the missing guid', async () => {
    const body = await envelopeOf(
      await getQuery({ module: 'contract', action: 'checkverifystatus' }),
    );

    expect(body).toEqual({ status: '0', message: 'NOTOK', result: 'Missing parameter: guid' });
  });
});

describe('module=contract&action=getsourcecode', () => {
  it('returns the single-file record for a verified contract', async () => {
    mocks.getContractSource.mockResolvedValue({
      name: 'Storage',
      sourceCode: 'contract Storage {}',
      sourceFiles: [{ filename: 'Storage.sol', content: 'contract Storage {}' }],
      abi: ABI_STRING,
      compilerVersion: '0.8.37+commit.f401782d',
      optimizationEnabled: true,
      optimizationRuns: 200,
      evmVersion: 'paris',
      verificationStatus: 'verified',
      verificationSource: 'local-compile',
    });

    const body = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getsourcecode', address: ADDRESS }),
    );

    expect(body).toEqual({
      status: '1',
      message: 'OK',
      result: [
        {
          SourceCode: 'contract Storage {}',
          ABI: ABI_STRING,
          ContractName: 'Storage',
          CompilerVersion: 'v0.8.37+commit.f401782d',
          OptimizationUsed: '1',
          Runs: '200',
          ConstructorArguments: '',
          EVMVersion: 'paris',
          Library: '',
          LicenseType: 'None',
          Proxy: '0',
          Implementation: '',
          SwarmSource: '',
        },
      ],
    });
  });

  it('wraps multi-file sources in a Standard-JSON-shaped string without doubling the v', async () => {
    mocks.getContractSource.mockResolvedValue({
      name: 'Vault',
      sourceCode: 'contract Vault {}',
      sourceFiles: [
        { filename: 'Vault.sol', content: 'contract Vault {}' },
        { filename: 'Math.sol', content: 'library Math {}' },
      ],
      abi: ABI_STRING,
      compilerVersion: 'v0.8.37+commit.f401782d',
      verificationStatus: 'verified',
      verificationSource: 'sourcify',
    });

    const body = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getsourcecode', address: ADDRESS }),
    );
    const [record] = body.result as Array<Record<string, string>>;

    expect(record.CompilerVersion).toBe('v0.8.37+commit.f401782d');
    expect(record.OptimizationUsed).toBe('0');
    expect(record.Runs).toBe('0');
    expect(record.EVMVersion).toBe('Default');
    expect(JSON.parse(record.SourceCode)).toEqual({
      language: 'Solidity',
      sources: { 'Vault.sol': 'contract Vault {}', 'Math.sol': 'library Math {}' },
      settings: { optimizer: { enabled: false, runs: 0 } },
    });
  });

  it('answers status 1 with an empty record for an unknown or unverified contract', async () => {
    const unknown = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getsourcecode', address: ADDRESS }),
    );
    expect(unknown.status).toBe('1');
    const [record] = unknown.result as Array<Record<string, string>>;
    expect(record.SourceCode).toBe('');
    expect(record.ABI).toBe('Contract source code not verified');

    mocks.getContractSource.mockResolvedValue({
      name: 'Storage',
      sourceCode: '',
      abi: '[]',
      verificationStatus: 'unverified',
      verificationSource: 'none',
    });
    const unverified = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getsourcecode', address: ADDRESS }),
    );
    expect(unverified.status).toBe('1');
    expect((unverified.result as Array<Record<string, string>>)[0].ABI).toBe(
      'Contract source code not verified',
    );
  });

  it('answers NOTOK when the source lookup throws', async () => {
    mocks.getContractSource.mockRejectedValue(new Error('db down'));

    const body = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getsourcecode', address: ADDRESS }),
    );

    expect(body.status).toBe('0');
    expect(String(body.result)).toContain('Unable to read the contract source');
  });

  it('names the missing address parameter', async () => {
    const body = await envelopeOf(await getQuery({ module: 'contract', action: 'getsourcecode' }));

    expect(body).toEqual({ status: '0', message: 'NOTOK', result: 'Missing parameter: address' });
  });
});

describe('module=contract&action=getabi', () => {
  it('returns the ABI string for a verified contract', async () => {
    mocks.getContractSource.mockResolvedValue({
      sourceCode: 'contract Storage {}',
      abi: ABI_STRING,
      verificationStatus: 'verified',
      verificationSource: 'local-compile',
    });

    const body = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getabi', address: ADDRESS }),
    );

    expect(body).toEqual({ status: '1', message: 'OK', result: ABI_STRING });
  });

  it('answers NOTOK for an unverified or unknown contract', async () => {
    const unknown = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getabi', address: ADDRESS }),
    );
    expect(unknown).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Contract source code not verified',
    });

    mocks.getContractSource.mockResolvedValue({
      sourceCode: '',
      abi: '[]',
      verificationStatus: 'unverified',
      verificationSource: 'none',
    });
    const unverified = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getabi', address: ADDRESS }),
    );
    expect(unverified).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Contract source code not verified',
    });
  });
});

describe('module=contract&action=getcontractcreation', () => {
  const creatorA = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';
  const creatorB = '0x9999999999999999999999999999999999999999';

  it('returns creator and tx hash for the addresses it can locate', async () => {
    mocks.getContractCreationInfo.mockImplementation(async (_chainId: number, address: string) =>
      address.toLowerCase() === ADDRESS
        ? {
            txHash: '0xaaa',
            blockNumber: 10,
            creator: creatorA,
            timestamp: 1,
            gasUsed: 1n,
            gasPrice: 1n,
          }
        : null,
    );
    const other = '0x2222222222222222222222222222222222222222';

    const body = await envelopeOf(
      await getQuery({
        module: 'contract',
        action: 'getcontractcreation',
        contractaddresses: `${ADDRESS},${other}`,
      }),
    );

    expect(body.status).toBe('1');
    expect(body.result).toEqual([
      { contractAddress: ADDRESS, contractCreator: creatorA, txHash: '0xaaa' },
    ]);
    expect(mocks.getContractCreationInfo).toHaveBeenCalledTimes(2);
  });

  it('answers NOTOK naming the requested list when nothing is found', async () => {
    const body = await envelopeOf(
      await getQuery({
        module: 'contract',
        action: 'getcontractcreation',
        contractaddresses: `${ADDRESS},0x2222222222222222222222222222222222222222`,
      }),
    );

    expect(body).toEqual({
      status: '0',
      message: 'NOTOK',
      result: `Unable to locate ContractCode at ${ADDRESS},0x2222222222222222222222222222222222222222`,
    });
  });

  it('skips malformed addresses and caps the lookup at five', async () => {
    const addresses = Array.from({ length: 7 }, (_, index) => `0x${String(index + 1).repeat(40)}`);
    mocks.getContractCreationInfo.mockImplementation(async (_chainId: number, address: string) => ({
      txHash: `0x${address.slice(2, 5)}`,
      blockNumber: 1,
      creator: creatorB,
      timestamp: 1,
      gasUsed: 1n,
      gasPrice: 1n,
    }));

    const body = await envelopeOf(
      await getQuery({
        module: 'contract',
        action: 'getcontractcreation',
        contractaddresses: ['0x123', ...addresses].join(','),
      }),
    );

    expect(body.status).toBe('1');
    expect((body.result as unknown[]).length).toBe(5);
    expect(mocks.getContractCreationInfo).toHaveBeenCalledTimes(5);
  });

  it('names the missing contractaddresses parameter', async () => {
    const body = await envelopeOf(
      await getQuery({ module: 'contract', action: 'getcontractcreation' }),
    );

    expect(body).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Missing parameter: contractaddresses',
    });
  });
});

describe('dispatch and validation', () => {
  it('answers NOTOK for an unknown action and for an unknown module', async () => {
    const action = await envelopeOf(await getQuery({ module: 'contract', action: 'frobnicate' }));
    expect(action).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Unknown action: contract.frobnicate',
    });

    const module = await envelopeOf(await getQuery({ module: 'account', action: 'balance' }));
    expect(module).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Unknown action: account.balance',
    });
  });

  it('names the missing module and action parameters', async () => {
    expect(await envelopeOf(await getQuery({ action: 'getsourcecode' }))).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Missing parameter: module',
    });
    expect(await envelopeOf(await getQuery({ module: 'contract' }))).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Missing parameter: action',
    });
  });

  it('answers an invalid or unsupported chain id with the standard 400 error, not an envelope', async () => {
    const unsupported = await app.request(
      `/chains/999999999/etherscan?module=contract&action=getsourcecode&address=${ADDRESS}`,
    );
    expect(unsupported.status).toBe(400);

    const malformed = await app.request(
      `/chains/abc/etherscan?module=contract&action=getsourcecode&address=${ADDRESS}`,
    );
    expect(malformed.status).toBe(400);
    expect(mocks.getContractSource).not.toHaveBeenCalled();
  });

  it('answers a malformed address with the standard 400 error, not an envelope', async () => {
    const res = await getQuery({
      module: 'contract',
      action: 'getabi',
      address: '0x1234',
    });

    expect(res.status).toBe(400);
    expect(mocks.getContractSource).not.toHaveBeenCalled();
  });
});
