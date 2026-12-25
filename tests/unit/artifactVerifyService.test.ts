import { afterEach, describe, expect, it, vi } from 'vitest';
import { chmod, mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Address } from 'viem';
import {
  ArtifactVerifyService,
  applyRemappings,
  buildFoundryStandardJsonInput,
  capSummaryItems,
  classifyArtifactJson,
  compileDedupeHash,
  emptyArtifactScanSummary,
  foundrySkipReason,
  parseArtifactDirs,
  parseFoundryMetadata,
  parseFoundryToml,
  parseRemappingsText,
  sortRemappings,
  summarizeItems,
  type ArtifactRpcClient,
  type ArtifactScanItem,
  type ArtifactScanStatus,
  type ArtifactSourceStore,
  type ArtifactVerifyDeps,
} from '@/services/ArtifactVerifyService';
import type {
  CompileBatchContract,
  CompileBatchOutcome,
  CompileVerificationPayload,
} from '@/services/CompileVerifyService';
import type { ContractSource } from '@/services/contractSource/types';
import type { VerificationSource } from '@/types/contractSource';
import { checksumAddress } from '@/util/address';

const COMPILER = '0.8.24+commit.e11b9ed9';
const HARDHAT_COMPILER = '0.8.20+commit.a1b79de6';
const RUNTIME_A = '0x6080604052';
const RUNTIME_B = '0x60a0604052';
const METADATA_A = 'a164736f6c630006';
const METADATA_B = 'a165736f6c63010007';
const CODE_A = `${RUNTIME_A}${METADATA_A}`;
const CODE_A_OTHER_METADATA = `${RUNTIME_A}${METADATA_B}`;
const CODE_B_COMPILED = `${RUNTIME_B}${METADATA_B}`;
const CODE_B_ONCHAIN = `${RUNTIME_B}${METADATA_A}`;
const CODE_MISMATCH = `0x60ff604052${METADATA_A}`;
const DEPLOY_ADDRESS: Address = '0x5fbdb2315678afecb367f032d93f642f64180aa3';
const ADDRESS_A: Address = '0xe7f1725e7734ce288f8367e1bb143e90bb3f0512';
const ADDRESS_B: Address = '0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0';
const TX_CREATE_A: Address = '0x1111111111111111111111111111111111111111111111111111111111111111';
const TX_CREATE_B: Address = '0x2222222222222222222222222222222222222222222222222222222222222222';
const TX_CALL: Address = '0x3333333333333333333333333333333333333333333333333333333333333333';

const COUNTER_SOURCE =
  '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\ncontract Counter { uint256 public count; }\n';
const SCRIPT_SOURCE =
  '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\nimport "forge-std/Script.sol";\n';
const CONTRACT_A_SOURCE =
  'pragma solidity ^0.8.20; contract A { function a() external pure returns (uint256) { return 1; } }';
const CONTRACT_B_SOURCE =
  'pragma solidity ^0.8.20; contract B { function b() external pure returns (uint256) { return 2; } }';

const tempDirs: string[] = [];

const makeTempDir = async (): Promise<string> => {
  const dir = await mkdtemp(path.join(tmpdir(), 'artifact-verify-'));
  tempDirs.push(dir);
  return dir;
};

const writeFiles = async (root: string, files: Record<string, string>): Promise<void> => {
  for (const [relative, content] of Object.entries(files)) {
    const absolute = path.join(root, relative);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, content);
  }
};

afterEach(async () => {
  delete process.env.ARTIFACT_DIRS;
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

type MetadataOptions = {
  remappings?: string[] | null;
  sources?: Record<string, unknown>;
  compilerVersion?: string;
  optimizerRuns?: number;
};

const buildMetadata = (options: MetadataOptions = {}): Record<string, unknown> => {
  const settings: Record<string, unknown> = {
    compilationTarget: { 'src/Counter.sol': 'Counter' },
    optimizer: { enabled: true, runs: options.optimizerRuns ?? 200 },
    evmVersion: 'cancun',
  };
  if (options.remappings !== null) {
    settings.remappings = options.remappings ?? ['forge-std/=lib/forge-std/src/'];
  }
  return {
    compiler: { version: options.compilerVersion ?? COMPILER },
    language: 'Solidity',
    settings,
    sources: options.sources ?? { 'src/Counter.sol': {}, 'forge-std/Script.sol': {} },
  };
};

type FoundryArtifactOverrides = {
  metadata?: Record<string, unknown>;
  metadataString?: boolean;
  deployedObject?: string;
  deployedLinkReferences?: Record<string, unknown>;
  bytecodeLinkReferences?: Record<string, unknown>;
};

const foundryArtifactJson = (overrides: FoundryArtifactOverrides = {}): Record<string, unknown> => {
  const metadata = overrides.metadata ?? buildMetadata();
  return {
    abi: [
      {
        type: 'function',
        name: 'count',
        inputs: [],
        outputs: [{ name: '', type: 'uint256' }],
        stateMutability: 'view',
      },
    ],
    bytecode: { object: '0x6080604052', linkReferences: overrides.bytecodeLinkReferences ?? {} },
    deployedBytecode: {
      object: overrides.deployedObject ?? CODE_A,
      linkReferences: overrides.deployedLinkReferences ?? {},
    },
    metadata: overrides.metadataString === false ? metadata : JSON.stringify(metadata),
  };
};

const broadcastFile = (
  chain: number | string,
  transactions: Array<{ contractAddress: string; contractName?: string }>,
): Record<string, unknown> => ({ chain, transactions });

type FoundryProjectOptions = {
  artifact?: Record<string, unknown>;
  foundryToml?: string;
  broadcast?: Record<string, unknown>;
};

const buildFoundryProject = async (
  root: string,
  options: FoundryProjectOptions = {},
): Promise<string> => {
  const files: Record<string, string> = {
    'foundry.toml':
      options.foundryToml ?? '[profile.default]\nsrc = "src"\nout = "out"\nlibs = ["lib"]\n',
    'src/Counter.sol': COUNTER_SOURCE,
    'lib/forge-std/src/Script.sol': SCRIPT_SOURCE,
    'out/Counter.sol/Counter.json': JSON.stringify(options.artifact ?? foundryArtifactJson()),
  };
  if (options.broadcast !== undefined) {
    files['broadcast/Counter.s.sol/31337/run-latest.json'] = JSON.stringify(options.broadcast);
  }
  await writeFiles(root, files);
  return path.join(root, 'out', 'Counter.sol', 'Counter.json');
};

const buildInfoJson = (
  overrides: { sources?: Record<string, { content: string }>; solcLongVersion?: string } = {},
): Record<string, unknown> => ({
  id: '0123abcd',
  _format: 'hh-sol-build-info-1',
  solcVersion: '0.8.20+commit.a1b79de6',
  solcLongVersion: overrides.solcLongVersion ?? `v${HARDHAT_COMPILER}`,
  input: {
    language: 'Solidity',
    sources: overrides.sources ?? {
      'contracts/A.sol': { content: CONTRACT_A_SOURCE },
      'contracts/B.sol': { content: CONTRACT_B_SOURCE },
    },
    settings: {
      optimizer: { enabled: false, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.deployedBytecode.object'] } },
    },
  },
  output: {},
});

const counterPayload: CompileVerificationPayload = {
  name: 'Counter',
  abi: '[{"type":"function","name":"count","inputs":[],"outputs":[{"name":"","type":"uint256"}],"stateMutability":"view"}]',
  sourceFiles: [{ filename: 'src/Counter.sol', content: COUNTER_SOURCE }],
  sourceCode: COUNTER_SOURCE,
  sourceMap: {
    runtime: '0:10:0:-:0',
    creation: '0:20:0:-:0',
    sourceIds: { 'src/Counter.sol': 0 },
  },
  compilerVersion: COMPILER,
  optimizationEnabled: true,
  optimizationRuns: 200,
  evmVersion: 'cancun',
};

const counterContract = (runtimeBytecode: string | null = CODE_A): CompileBatchContract => ({
  key: 'src/Counter.sol:Counter',
  name: 'Counter',
  abi: counterPayload.abi,
  runtimeBytecode,
  saved: counterPayload,
});

const okOutcome = (contracts: CompileBatchContract[]): CompileBatchOutcome => ({
  ok: true,
  compilerVersion: COMPILER,
  warnings: [],
  contracts,
});

const payloadFor = (
  name: string,
  filename: string,
  content: string,
): CompileVerificationPayload => ({
  name,
  abi: '[]',
  sourceFiles: [{ filename, content }],
  sourceCode: content,
  compilerVersion: HARDHAT_COMPILER,
  optimizationEnabled: false,
  optimizationRuns: 200,
});

const hardhatContracts = (): CompileBatchContract[] => [
  {
    key: 'contracts/A.sol:A',
    name: 'A',
    abi: '[]',
    runtimeBytecode: CODE_A,
    saved: payloadFor('A', 'contracts/A.sol', CONTRACT_A_SOURCE),
  },
  {
    key: 'contracts/B.sol:B',
    name: 'B',
    abi: '[]',
    runtimeBytecode: CODE_B_COMPILED,
    saved: payloadFor('B', 'contracts/B.sol', CONTRACT_B_SOURCE),
  },
  {
    key: 'contracts/C.sol:C',
    name: 'C',
    abi: '[]',
    runtimeBytecode: null,
    saved: payloadFor('C', 'contracts/C.sol', CONTRACT_A_SOURCE),
  },
];

type CompileInput = { compilerVersion: string; standardJsonInput: unknown };

const makeCompile = (
  impl: (input: CompileInput) => Promise<CompileBatchOutcome> = async () =>
    okOutcome([counterContract()]),
) => vi.fn((input: CompileInput) => impl(input));

type RpcCalls = { getCode: string[]; getBlock: string[]; getBlockNumber: number };

type FakeRpcOptions = {
  latest?: bigint;
  code?: Record<string, string>;
  blocks?: Array<{ number: bigint; txs: Array<{ hash: Address; to: Address | null }> }>;
  receipts?: Record<string, Address | null>;
  failBlockNumber?: Error;
};

const createFakeRpc = (
  options: FakeRpcOptions = {},
): { client: ArtifactRpcClient; calls: RpcCalls } => {
  const calls: RpcCalls = { getCode: [], getBlock: [], getBlockNumber: 0 };
  const code = new Map(
    Object.entries(options.code ?? {}).map(([address, bytecode]) => [
      address.toLowerCase(),
      bytecode,
    ]),
  );
  const blocks = new Map((options.blocks ?? []).map(block => [block.number, block.txs]));
  const client: ArtifactRpcClient = {
    getBlockNumber: async () => {
      calls.getBlockNumber += 1;
      if (options.failBlockNumber !== undefined) throw options.failBlockNumber;
      return options.latest ?? 0n;
    },
    getCode: async ({ address }) => {
      calls.getCode.push(address);
      return code.get(address.toLowerCase()) ?? '0x';
    },
    getBlock: async ({ blockNumber }) => {
      calls.getBlock.push(blockNumber.toString());
      const txs = blocks.get(blockNumber);
      return txs === undefined ? null : { transactions: txs };
    },
    getTransactionReceipt: async ({ hash }) => {
      const created = options.receipts?.[hash];
      return created === undefined ? null : { contractAddress: created };
    },
  };
  return { client, calls };
};

type StoreRow = {
  verificationStatus: ContractSource['verificationStatus'];
  verificationSource: VerificationSource;
};

const makeContractSource = (chainId: number, address: Address, row: StoreRow): ContractSource => ({
  chainId,
  address,
  sourceCode: '',
  abi: '[]',
  verificationStatus: row.verificationStatus,
  verificationSource: row.verificationSource,
  lastChecked: new Date(),
});

const createFakeStore = (
  initial: Array<{ chainId: number; address: Address; row: StoreRow }> = [],
) => {
  const rows = new Map<string, StoreRow>();
  for (const entry of initial)
    rows.set(`${entry.chainId}:${entry.address.toLowerCase()}`, entry.row);
  const writes: Array<{
    chainId: number;
    address: Address;
    input: CompileVerificationPayload;
    source: 'artifact';
  }> = [];
  const cleared: Array<{ chainId: number; address: Address }> = [];
  const store: ArtifactSourceStore = {
    getStoredSource: vi.fn(async (chainId, address) => {
      const row = rows.get(`${chainId}:${address.toLowerCase()}`);
      return row === undefined ? null : makeContractSource(chainId, address, row);
    }),
    clearCache: vi.fn(async (chainId, address) => {
      cleared.push({ chainId, address });
    }),
    saveLocalCompileVerification: vi.fn(async (chainId, address, input, verificationSource) => {
      const row: StoreRow = { verificationStatus: 'verified', verificationSource };
      rows.set(`${chainId}:${address.toLowerCase()}`, row);
      writes.push({ chainId, address, input, source: verificationSource });
      return makeContractSource(chainId, address, row);
    }),
    getContractSource: vi.fn(async (chainId, address) => {
      const row = rows.get(`${chainId}:${address.toLowerCase()}`);
      return row === undefined ? null : makeContractSource(chainId, address, row);
    }),
  };
  return { store, rows, writes, cleared };
};

type ServiceOptions = {
  dirs: string | undefined;
  compile?: ArtifactVerifyDeps['compile'];
  store: ArtifactSourceStore;
  rpc?: ArtifactRpcClient | ((chainId: number) => ArtifactRpcClient | Promise<ArtifactRpcClient>);
  chainIds?: () => Promise<number[]>;
};

const newService = (options: ServiceOptions): ArtifactVerifyService => {
  const compile = options.compile ?? makeCompile();
  const rpc = options.rpc ?? createFakeRpc().client;
  return new ArtifactVerifyService({
    artifactDirsEnv: () => options.dirs,
    compile,
    sourceStore: options.store,
    getRpcClient: async chainId => (typeof rpc === 'function' ? rpc(chainId) : rpc),
    readCandidateChainIds: options.chainIds ?? (async () => []),
  });
};

describe('configuration', () => {
  it('parses ARTIFACT_DIRS by trimming and dropping empty entries', () => {
    expect(parseArtifactDirs(undefined)).toEqual([]);
    expect(parseArtifactDirs('')).toEqual([]);
    expect(parseArtifactDirs(' , ,')).toEqual([]);
    expect(parseArtifactDirs(' out , ,dist/artifacts ')).toEqual(['out', 'dist/artifacts']);
  });

  it('returns the empty summary and never scans while ARTIFACT_DIRS is unset', async () => {
    const compile = makeCompile();
    const fakeStore = createFakeStore();
    const service = newService({
      dirs: undefined,
      compile,
      store: fakeStore.store,
      rpc: createFakeRpc().client,
    });
    expect(service.getSummary()).toEqual(emptyArtifactScanSummary());
    expect(emptyArtifactScanSummary()).toEqual({
      configured: false,
      dirs: [],
      missingDirs: [],
      running: false,
      lastScanAt: null,
      durationMs: null,
      counts: {
        artifacts: 0,
        verified: 0,
        alreadyVerified: 0,
        unmatched: 0,
        skipped: 0,
        errors: 0,
      },
      items: [],
      chainErrors: [],
    });
    expect(await service.scan()).toEqual(emptyArtifactScanSummary());
    await service.startupScan();
    expect(compile).not.toHaveBeenCalled();
    expect(fakeStore.store.getStoredSource).not.toHaveBeenCalled();
    expect(service.getSummary().lastScanAt).toBeNull();
  });

  it('reads ARTIFACT_DIRS per scan through the default env lookup', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    process.env.ARTIFACT_DIRS = root;
    const compile = makeCompile();
    const service = new ArtifactVerifyService({
      compile,
      sourceStore: createFakeStore().store,
      getRpcClient: async () =>
        createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } }).client,
      readCandidateChainIds: async () => [],
    });
    expect(service.getSummary()).toEqual({
      ...emptyArtifactScanSummary(),
      configured: true,
      dirs: [root],
    });
    const summary = await service.scan();
    expect(summary.configured).toBe(true);
    expect(summary.dirs).toEqual([root]);
    expect(summary.counts.verified).toBe(1);
    await service.startupScan();
    expect(compile).toHaveBeenCalledTimes(1);
    expect(service.getSummary().lastScanAt).toEqual(expect.any(String));
    expect(service.getSummary().counts.verified).toBe(1);
    delete process.env.ARTIFACT_DIRS;
    expect(service.getSummary()).toEqual(emptyArtifactScanSummary());
  });
});

describe('pure helpers', () => {
  it('parses foundry.toml profile.default src/libs/remappings including multi-line arrays', () => {
    const parsed = parseFoundryToml(
      [
        '# top-level comment',
        'src = "top"',
        '[profile.default]',
        `src = 'contracts' # trailing comment`,
        'libs = [',
        '  "lib",',
        '  "dependencies",',
        ']',
        'remappings = ["a/=lib/a/src/", ":b/=lib/b/"] # comment',
        '[profile.ci]',
        'src = "ignored"',
        'remappings = ["ignored/=x/"]',
      ].join('\n'),
    );
    expect(parsed).toEqual({
      src: 'contracts',
      libs: ['lib', 'dependencies'],
      remappings: ['a/=lib/a/src/', ':b/=lib/b/'],
    });
  });

  it('falls back to defaults when foundry.toml omits keys', () => {
    expect(parseFoundryToml('[profile.default]\noptimizer = true\n')).toEqual({
      src: 'src',
      libs: ['lib'],
      remappings: [],
    });
  });

  it('parses remappings.txt lines, skipping blanks and comments', () => {
    expect(
      parseRemappingsText('# c\n\nforge-std/=lib/forge-std/src/\n  ds-test/=lib/ds-test/src/  \n'),
    ).toEqual([
      { context: 'forge-std/', target: 'lib/forge-std/src/' },
      { context: 'ds-test/', target: 'lib/ds-test/src/' },
    ]);
  });

  it('applies longest-prefix remappings with contexts stripped and chains replacements', () => {
    const remappings = sortRemappings([
      { context: 'forge-std/', target: 'lib/forge-std/src/' },
      { context: 'forge-std/Script.sol', target: 'scripts/Script.sol' },
      { context: 'a/', target: 'b/' },
      { context: 'b/', target: 'c/' },
      { context: 'self/', target: 'self/' },
    ]);
    expect(applyRemappings('forge-std/Script.sol', remappings)).toBe('scripts/Script.sol');
    expect(applyRemappings('forge-std/Test.sol', remappings)).toBe('lib/forge-std/src/Test.sol');
    expect(applyRemappings('a/x.sol', remappings)).toBe('c/x.sol');
    expect(applyRemappings('lib/x.sol', remappings)).toBe('lib/x.sol');
    expect(applyRemappings('self/x.sol', remappings)).toBe('self/x.sol');
  });

  it('builds foundry standard JSON inputs from the settings allowlist without compilationTarget', () => {
    const input = buildFoundryStandardJsonInput(
      { 'src/Counter.sol': { content: 'x' } },
      {
        compilationTarget: { 'src/Counter.sol': 'Counter' },
        optimizer: { enabled: true, runs: 200 },
        evmVersion: 'cancun',
        remappings: ['a/=b/'],
        outputSelection: { '*': { '*': ['abi'] } },
        unknownKey: true,
      },
    );
    expect(input).toEqual({
      language: 'Solidity',
      sources: { 'src/Counter.sol': { content: 'x' } },
      settings: {
        optimizer: { enabled: true, runs: 200 },
        evmVersion: 'cancun',
        remappings: ['a/=b/'],
      },
    });
  });

  it('classifies hardhat build-info and foundry artifacts with string or object metadata', () => {
    expect(classifyArtifactJson(buildInfoJson())).toMatchObject({
      kind: 'hardhat-build-info',
      compilerVersion: HARDHAT_COMPILER,
    });
    expect(classifyArtifactJson(foundryArtifactJson())).toMatchObject({
      kind: 'foundry-artifact',
      compilerVersion: COMPILER,
      compilationTarget: { file: 'src/Counter.sol', name: 'Counter' },
    });
    const fromObject = classifyArtifactJson(foundryArtifactJson({ metadataString: false }));
    expect(fromObject?.kind).toBe('foundry-artifact');
    expect(classifyArtifactJson({ name: 'pkg', version: '1.0.0' })).toBeNull();
    expect(classifyArtifactJson({ abi: [] })).toBeNull();
    expect(classifyArtifactJson([1, 2, 3])).toBeNull();
    expect(classifyArtifactJson('not an object')).toBeNull();
    expect(classifyArtifactJson({ abi: [], deployedBytecode: { object: '0x' } })).toBeNull();
    expect(parseFoundryMetadata('{invalid')).toBeNull();
  });

  it('detects foundry artifacts that need skipping', () => {
    const skipReason = (overrides: FoundryArtifactOverrides): string | undefined => {
      const classified = classifyArtifactJson(foundryArtifactJson(overrides));
      if (classified?.kind !== 'foundry-artifact') throw new Error('expected a foundry artifact');
      return foundrySkipReason(classified);
    };
    expect(skipReason({})).toBeUndefined();
    expect(skipReason({ deployedObject: '0x' })).toContain('no deployed bytecode');
    expect(skipReason({ deployedObject: '' })).toContain('no deployed bytecode');
    expect(
      skipReason({
        deployedLinkReferences: { 'src/Lib.sol': { Lib: [{ start: 1, length: 20 }] } },
      }),
    ).toContain('library linking');
    expect(
      skipReason({
        bytecodeLinkReferences: { 'src/Lib.sol': { Lib: [{ start: 1, length: 20 }] } },
      }),
    ).toContain('library linking');
  });

  it('sorts and caps summary items at 100 while counts span every item', () => {
    const statuses: ArtifactScanStatus[] = ['verified', 'unmatched', 'skipped'];
    const items: ArtifactScanItem[] = Array.from({ length: 150 }, (_, index) => ({
      dir: index % 2 === 0 ? 'b' : 'a',
      path: `file-${String(index).padStart(3, '0')}.json`,
      kind: 'foundry-artifact' as const,
      contractName: `C${index}`,
      status: statuses[index % 3],
    }));
    const capped = capSummaryItems(items);
    expect(capped).toHaveLength(100);
    expect(capped[0]).toMatchObject({ dir: 'a', path: 'file-001.json' });
    const resorted = [...capped].sort(
      (a, b) => a.dir.localeCompare(b.dir) || a.path.localeCompare(b.path),
    );
    expect(capped).toEqual(resorted);
    expect(summarizeItems(items)).toEqual({
      artifacts: 150,
      verified: 50,
      alreadyVerified: 0,
      unmatched: 50,
      skipped: 50,
      errors: 0,
    });
  });

  it('hashes compile inputs by compiler version and normalized input', () => {
    const input = { language: 'Solidity', sources: { 'a.sol': { content: 'x' } }, settings: {} };
    expect(compileDedupeHash(COMPILER, input)).toBe(compileDedupeHash(COMPILER, { ...input }));
    expect(compileDedupeHash(COMPILER, input)).not.toBe(
      compileDedupeHash('0.8.25+commit.b61c2a91', input),
    );
  });
});

describe('foundry artifact scanning', () => {
  it('compiles once, matches a broadcast deployment and persists verificationSource artifact', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    await writeFiles(root, {
      'broadcast/Counter.s.sol/5/run-latest.json': JSON.stringify(
        broadcastFile(5, [{ contractAddress: ADDRESS_B }]),
      ),
    });
    const rpc = createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } });
    const fakeStore = createFakeStore();
    const compile = makeCompile();
    const service = newService({
      dirs: root,
      compile,
      store: fakeStore.store,
      rpc: rpc.client,
    });

    const summary = await service.scan();

    expect(summary.configured).toBe(true);
    expect(summary.dirs).toEqual([root]);
    expect(summary.missingDirs).toEqual([]);
    expect(summary.running).toBe(false);
    expect(summary.lastScanAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(summary.durationMs).toEqual(expect.any(Number));
    expect(summary.chainErrors).toEqual([]);
    expect(summary.scanError).toBeUndefined();
    expect(summary.counts).toEqual({
      artifacts: 1,
      verified: 1,
      alreadyVerified: 0,
      unmatched: 0,
      skipped: 0,
      errors: 0,
    });
    expect(summary.items).toEqual([
      {
        dir: root,
        path: 'out/Counter.sol/Counter.json',
        kind: 'foundry-artifact',
        contractName: 'src/Counter.sol:Counter',
        compilerVersion: COMPILER,
        status: 'verified',
        chainId: 31337,
        address: checksumAddress(DEPLOY_ADDRESS),
        tier: 'exact',
        reason: 'runtime bytecode matches the on-chain code exactly',
      },
    ]);

    expect(compile).toHaveBeenCalledTimes(1);
    expect(compile.mock.calls[0]?.[0]).toEqual({
      compilerVersion: COMPILER,
      standardJsonInput: {
        language: 'Solidity',
        sources: {
          'forge-std/Script.sol': { content: SCRIPT_SOURCE },
          'src/Counter.sol': { content: COUNTER_SOURCE },
        },
        settings: {
          optimizer: { enabled: true, runs: 200 },
          evmVersion: 'cancun',
          remappings: ['forge-std/=lib/forge-std/src/'],
        },
      },
    });
    expect(fakeStore.cleared).toEqual([
      { chainId: 31337, address: checksumAddress(DEPLOY_ADDRESS) },
    ]);
    expect(fakeStore.writes).toHaveLength(1);
    expect(fakeStore.writes[0]).toMatchObject({
      chainId: 31337,
      address: checksumAddress(DEPLOY_ADDRESS),
      input: counterPayload,
      source: 'artifact',
    });
    expect(fakeStore.store.getContractSource).toHaveBeenCalledWith(
      31337,
      checksumAddress(DEPLOY_ADDRESS),
    );
    expect(rpc.calls.getBlockNumber).toBe(1);
    expect(rpc.calls.getBlock).toEqual([]);
  });

  it('resolves sources through lib-derived remappings when no explicit remappings exist', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root, {
      artifact: foundryArtifactJson({
        metadata: buildMetadata({ remappings: null }),
        metadataString: false,
      }),
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    const compile = makeCompile();
    const service = newService({
      dirs: root,
      compile,
      store: createFakeStore().store,
      rpc: createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } }).client,
    });

    const summary = await service.scan();

    expect(summary.items[0]?.status).toBe('verified');
    expect(compile).toHaveBeenCalledTimes(1);
  });

  it('resolves sources through remappings.txt, src-dir fallback and string broadcast chains', async () => {
    const root = await makeTempDir();
    await writeFiles(root, {
      'foundry.toml': '[profile.default]\nsrc = "contracts"\nlibs = []\n',
      'contracts/Counter.sol': COUNTER_SOURCE,
      'lib/forge-std/src/Script.sol': SCRIPT_SOURCE,
      'remappings.txt': 'forge-std/=lib/forge-std/src/\n',
      'out/Counter.sol/Counter.json': JSON.stringify(
        foundryArtifactJson({
          metadata: buildMetadata({
            remappings: null,
            sources: { 'Counter.sol': {}, 'forge-std/Script.sol': {} },
          }),
        }),
      ),
      'broadcast/Counter.s.sol/31337/run-latest.json': JSON.stringify(
        broadcastFile('31337', [{ contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' }]),
      ),
    });
    const compile = makeCompile();
    const service = newService({
      dirs: root,
      compile,
      store: createFakeStore().store,
      rpc: createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } }).client,
    });

    const summary = await service.scan();

    expect(summary.items[0]?.status).toBe('verified');
    expect(compile.mock.calls[0]?.[0].standardJsonInput).toMatchObject({
      sources: {
        'Counter.sol': { content: COUNTER_SOURCE },
        'forge-std/Script.sol': { content: SCRIPT_SOURCE },
      },
    });
  });

  it('compiles two artifacts with the same compile input once per scan', async () => {
    const root = await makeTempDir();
    const artifactPath = await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    await writeFiles(root, {
      'out/Counter.sol/Counter-copy.json': JSON.stringify(foundryArtifactJson()),
    });
    const compile = makeCompile();
    const fakeStore = createFakeStore();
    const service = newService({
      dirs: root,
      compile,
      store: fakeStore.store,
      rpc: createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } }).client,
    });

    const summary = await service.scan();

    expect(compile).toHaveBeenCalledTimes(1);
    expect(fakeStore.writes).toHaveLength(1);
    expect(summary.counts).toMatchObject({ artifacts: 2, verified: 1, alreadyVerified: 1 });
    const byPath = new Map(summary.items.map(item => [item.path, item]));
    expect(byPath.get('out/Counter.sol/Counter-copy.json')?.status).toBe('verified');
    expect(byPath.get('out/Counter.sol/Counter.json')).toMatchObject({
      status: 'already-verified',
      reason: 'already verified via artifact',
      chainId: 31337,
      address: checksumAddress(DEPLOY_ADDRESS),
    });
    expect(artifactPath).toBe(path.join(root, 'out', 'Counter.sol', 'Counter.json'));
  });

  it('reuses unchanged artifact outcomes on rescan and re-evaluates when mtime or content changes', async () => {
    const root = await makeTempDir();
    const artifactPath = await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    const rpc = createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } });
    const fakeStore = createFakeStore();
    const compile = makeCompile();
    const service = newService({
      dirs: root,
      compile,
      store: fakeStore.store,
      rpc: rpc.client,
    });

    const first = await service.scan();
    expect(first.items[0]?.status).toBe('verified');
    expect(compile).toHaveBeenCalledTimes(1);
    expect(fakeStore.writes).toHaveLength(1);

    const second = await service.scan();
    expect(second.items[0]?.status).toBe('verified');
    expect(compile).toHaveBeenCalledTimes(1);
    expect(fakeStore.writes).toHaveLength(1);
    expect(fakeStore.cleared).toHaveLength(1);
    expect(rpc.calls.getBlockNumber).toBe(1);

    const bumped = new Date(Date.now() + 5000);
    await utimes(artifactPath, bumped, bumped);
    const third = await service.scan();
    expect(third.items[0]).toMatchObject({
      status: 'already-verified',
      reason: 'already verified via artifact',
    });
    expect(compile).toHaveBeenCalledTimes(1);
    expect(fakeStore.writes).toHaveLength(1);

    await writeFile(
      artifactPath,
      JSON.stringify(
        foundryArtifactJson({
          metadata: buildMetadata({ compilerVersion: '0.8.25+commit.b61c2a91' }),
        }),
      ),
    );
    const fourth = await service.scan();
    expect(fourth.items[0]).toMatchObject({
      status: 'already-verified',
      reason: 'already verified via artifact',
      compilerVersion: '0.8.25+commit.b61c2a91',
    });
    expect(compile).toHaveBeenCalledTimes(2);
    expect(fakeStore.writes).toHaveLength(1);

    fakeStore.rows.delete(`31337:${DEPLOY_ADDRESS.toLowerCase()}`);
    await utimes(
      artifactPath,
      new Date(bumped.getTime() + 5000),
      new Date(bumped.getTime() + 5000),
    );
    const fifth = await service.scan();
    expect(fifth.items[0]).toMatchObject({ status: 'verified', tier: 'exact' });
    expect(fakeStore.writes).toHaveLength(2);
    expect(compile).toHaveBeenCalledTimes(2);
  });

  it('marks a runtime mismatch as unmatched and never writes', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    const fakeStore = createFakeStore();
    const service = newService({
      dirs: root,
      store: fakeStore.store,
      rpc: createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_MISMATCH } }).client,
    });

    const summary = await service.scan();

    expect(summary.items[0]).toMatchObject({
      status: 'unmatched',
      contractName: 'src/Counter.sol:Counter',
    });
    expect(summary.items[0]?.reason).toBe('no matching deployment found on chain(s) 31337');
    expect(summary.items[0]?.address).toBeUndefined();
    expect(summary.counts).toMatchObject({ artifacts: 1, unmatched: 1, verified: 0 });
    expect(fakeStore.writes).toEqual([]);
    expect(fakeStore.cleared).toEqual([]);
    expect(fakeStore.store.getStoredSource).not.toHaveBeenCalled();
  });

  it('reports a missing source, a missing foundry.toml and compile failures as error items', async () => {
    const missingRoot = await makeTempDir();
    await writeFiles(missingRoot, {
      'foundry.toml': '[profile.default]\nsrc = "src"\nlibs = ["lib"]\n',
      'src/Counter.sol': COUNTER_SOURCE,
      'out/Counter.sol/Counter.json': JSON.stringify(
        foundryArtifactJson({
          metadata: buildMetadata({
            sources: { 'src/Counter.sol': {}, 'src/Missing.sol': {} },
          }),
        }),
      ),
    });
    const compile = makeCompile();
    const service = newService({
      dirs: missingRoot,
      compile,
      store: createFakeStore().store,
      rpc: createFakeRpc().client,
    });
    const summary = await service.scan();
    expect(summary.items[0]).toMatchObject({
      status: 'error',
      contractName: 'src/Counter.sol:Counter',
      compilerVersion: COMPILER,
    });
    expect(summary.items[0]?.reason).toContain('source not found: src/Missing.sol');
    expect(compile).not.toHaveBeenCalled();

    const noTomlRoot = await makeTempDir();
    await writeFiles(noTomlRoot, {
      'out/Counter.sol/Counter.json': JSON.stringify(foundryArtifactJson()),
    });
    const noTomlDir = path.join(noTomlRoot, 'out');
    const noTomlService = newService({
      dirs: noTomlDir,
      compile,
      store: createFakeStore().store,
      rpc: createFakeRpc().client,
    });
    const noTomlSummary = await noTomlService.scan();
    expect(noTomlSummary.items[0]).toMatchObject({
      status: 'error',
      path: 'Counter.sol/Counter.json',
    });
    expect(noTomlSummary.items[0]?.reason).toBe(`foundry.toml not found above ${noTomlDir}`);
  });

  it('turns thrown compile errors and compile_error outcomes into error items', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root);
    const compile = makeCompile(async () => {
      throw new Error('solc list unreachable');
    });
    const service = newService({
      dirs: root,
      compile,
      store: createFakeStore().store,
      rpc: createFakeRpc().client,
    });

    const first = await service.scan();
    expect(first.items[0]).toMatchObject({ status: 'error', reason: 'solc list unreachable' });
    await service.scan();
    expect(compile).toHaveBeenCalledTimes(2);

    compile.mockImplementation(async () => ({
      ok: false,
      kind: 'compile_error',
      errors: ['Counter.sol:9:5: Error: Undeclared identifier', 'second error'],
    }));
    const third = await service.scan();
    expect(third.items[0]?.status).toBe('error');
    expect(third.items[0]?.reason).toBe(
      'compile failed (2 errors): Counter.sol:9:5: Error: Undeclared identifier',
    );
    await service.scan();
    expect(compile).toHaveBeenCalledTimes(3);
  });

  it('skips interfaces and artifacts with unlinked libraries before requiring a project', async () => {
    const root = await makeTempDir();
    await writeFiles(root, {
      'out/Counter.sol/Interface.json': JSON.stringify(
        foundryArtifactJson({ deployedObject: '0x' }),
      ),
      'out/Counter.sol/Empty.json': JSON.stringify(foundryArtifactJson({ deployedObject: '' })),
      'out/Counter.sol/Linked.json': JSON.stringify(
        foundryArtifactJson({
          deployedLinkReferences: { 'src/Lib.sol': { Lib: [{ start: 1, length: 20 }] } },
        }),
      ),
      'out/Counter.sol/BytecodeLinked.json': JSON.stringify(
        foundryArtifactJson({
          bytecodeLinkReferences: { 'src/Lib.sol': { Lib: [{ start: 1, length: 20 }] } },
        }),
      ),
    });
    const compile = makeCompile();
    const service = newService({
      dirs: root,
      compile,
      store: createFakeStore().store,
      rpc: createFakeRpc().client,
    });

    const summary = await service.scan();

    expect(summary.counts).toEqual({
      artifacts: 4,
      verified: 0,
      alreadyVerified: 0,
      unmatched: 0,
      skipped: 4,
      errors: 0,
    });
    const byPath = new Map(summary.items.map(item => [item.path, item]));
    expect(byPath.get('out/Counter.sol/Interface.json')).toMatchObject({
      status: 'skipped',
      kind: 'foundry-artifact',
      compilerVersion: COMPILER,
      reason: 'no deployed bytecode (abstract contract or interface)',
    });
    expect(byPath.get('out/Counter.sol/Empty.json')?.reason).toBe(
      'no deployed bytecode (abstract contract or interface)',
    );
    expect(byPath.get('out/Counter.sol/Linked.json')?.reason).toBe(
      'needs library linking (link references present)',
    );
    expect(byPath.get('out/Counter.sol/BytecodeLinked.json')?.reason).toBe(
      'needs library linking (link references present)',
    );
    expect(compile).not.toHaveBeenCalled();
  });

  it('rejects traversal and absolute source keys in foundry metadata and hardhat build-info', async () => {
    const base = await makeTempDir();
    const root = path.join(base, 'proj');
    await writeFiles(base, { 'outside.sol': '// secret' });
    await writeFiles(root, {
      'foundry.toml': '[profile.default]\nsrc = "src"\nlibs = ["lib"]\n',
      'src/Counter.sol': COUNTER_SOURCE,
      'out/Traversal/Counter.json': JSON.stringify(
        foundryArtifactJson({ metadata: buildMetadata({ sources: { '../outside.sol': {} } }) }),
      ),
      'out/Absolute/Counter.json': JSON.stringify(
        foundryArtifactJson({ metadata: buildMetadata({ sources: { '/etc/passwd': {} } }) }),
      ),
      'artifacts/build-info/traversal.json': JSON.stringify(
        buildInfoJson({
          sources: {
            '../outside.sol': { content: 'x' },
            'contracts/A.sol': { content: CONTRACT_A_SOURCE },
          },
        }),
      ),
      'artifacts/build-info/absolute.json': JSON.stringify(
        buildInfoJson({
          sources: {
            '/abs/outside.sol': { content: 'x' },
            'contracts/A.sol': { content: CONTRACT_A_SOURCE },
          },
        }),
      ),
    });
    const compile = makeCompile();
    const fakeStore = createFakeStore();
    const service = newService({
      dirs: root,
      compile,
      store: fakeStore.store,
      rpc: createFakeRpc().client,
    });

    const summary = await service.scan();

    expect(summary.counts).toMatchObject({ artifacts: 4, errors: 4, verified: 0 });
    const byPath = new Map(summary.items.map(item => [item.path, item]));
    expect(byPath.get('out/Traversal/Counter.json')?.reason).toContain(
      'source path rejected: "../outside.sol"',
    );
    expect(byPath.get('out/Absolute/Counter.json')?.reason).toContain(
      'source path rejected: "/etc/passwd"',
    );
    expect(byPath.get('artifacts/build-info/traversal.json')?.reason).toContain(
      'source path rejected: "../outside.sol"',
    );
    expect(byPath.get('artifacts/build-info/absolute.json')?.reason).toContain(
      'source path rejected: "/abs/outside.sol"',
    );
    expect(compile).not.toHaveBeenCalled();
    expect(fakeStore.writes).toEqual([]);
  });
});

describe('hardhat build-info scanning', () => {
  it('verifies every compiled contract with runtime bytecode via creation-scan discovery', async () => {
    const root = await makeTempDir();
    await writeFiles(root, {
      'artifacts/build-info/abc123.json': JSON.stringify(buildInfoJson()),
    });
    const rpc = createFakeRpc({
      latest: 3n,
      blocks: [
        {
          number: 2n,
          txs: [
            { hash: TX_CREATE_A, to: null },
            { hash: TX_CALL, to: ADDRESS_B },
          ],
        },
        {
          number: 3n,
          txs: [
            { hash: TX_CREATE_B, to: null },
            { hash: TX_CALL, to: null },
          ],
        },
      ],
      receipts: { [TX_CREATE_A]: ADDRESS_A, [TX_CREATE_B]: ADDRESS_B, [TX_CALL]: null },
      code: { [ADDRESS_A]: CODE_A, [ADDRESS_B]: CODE_B_ONCHAIN },
    });
    const fakeStore = createFakeStore();
    const compile = makeCompile(async () => okOutcome(hardhatContracts()));
    const service = newService({
      dirs: root,
      compile,
      store: fakeStore.store,
      rpc: rpc.client,
    });

    const summary = await service.scan();

    expect(compile).toHaveBeenCalledTimes(1);
    expect(compile.mock.calls[0]?.[0].compilerVersion).toBe(HARDHAT_COMPILER);
    expect(compile.mock.calls[0]?.[0].standardJsonInput).toMatchObject({
      language: 'Solidity',
      sources: {
        'contracts/A.sol': { content: CONTRACT_A_SOURCE },
        'contracts/B.sol': { content: CONTRACT_B_SOURCE },
      },
    });
    expect(summary.counts).toEqual({
      artifacts: 2,
      verified: 2,
      alreadyVerified: 0,
      unmatched: 0,
      skipped: 0,
      errors: 0,
    });
    expect(summary.items).toHaveLength(2);
    const byContract = new Map(summary.items.map(item => [item.contractName, item]));
    expect(byContract.get('contracts/A.sol:A')).toEqual({
      dir: root,
      path: 'artifacts/build-info/abc123.json',
      kind: 'hardhat-build-info',
      contractName: 'contracts/A.sol:A',
      compilerVersion: HARDHAT_COMPILER,
      status: 'verified',
      chainId: 31337,
      address: checksumAddress(ADDRESS_A),
      tier: 'exact',
      reason: 'runtime bytecode matches the on-chain code exactly',
    });
    expect(byContract.get('contracts/B.sol:B')).toEqual({
      dir: root,
      path: 'artifacts/build-info/abc123.json',
      kind: 'hardhat-build-info',
      contractName: 'contracts/B.sol:B',
      compilerVersion: HARDHAT_COMPILER,
      status: 'verified',
      chainId: 31337,
      address: checksumAddress(ADDRESS_B),
      tier: 'matches-metadata-only',
      reason: 'runtime bytecode matches the on-chain code after metadata strip',
    });
    expect(byContract.get('contracts/C.sol:C')).toBeUndefined();
    expect(rpc.calls.getBlock).toEqual(['3', '2', '1', '0']);
    expect(rpc.calls.getCode).toHaveLength(2);
    expect(fakeStore.writes.map(write => write.input.name)).toEqual(['A', 'B']);
    expect(fakeStore.writes.every(write => write.source === 'artifact')).toBe(true);
  });

  it('skips the on-chain creation scan when the latest block is above 10_000', async () => {
    const root = await makeTempDir();
    await writeFiles(root, {
      'artifacts/build-info/abc123.json': JSON.stringify(buildInfoJson()),
    });
    const rpc = createFakeRpc({
      latest: 20_000n,
      blocks: [{ number: 20_000n, txs: [{ hash: TX_CREATE_A, to: null }] }],
      receipts: { [TX_CREATE_A]: ADDRESS_A },
      code: { [ADDRESS_A]: CODE_A },
    });
    const service = newService({
      dirs: root,
      compile: makeCompile(async () => okOutcome(hardhatContracts())),
      store: createFakeStore().store,
      rpc: rpc.client,
    });

    const summary = await service.scan();

    expect(rpc.calls.getBlock).toEqual([]);
    expect(rpc.calls.getBlockNumber).toBe(1);
    expect(summary.counts).toMatchObject({ artifacts: 2, unmatched: 2 });
    expect(summary.items[0]?.reason).toBe('no matching deployment found on chain(s) 31337');
  });
});

describe('persistence decisions', () => {
  const rowCases: Array<{
    label: string;
    row: StoreRow | null;
    status: ArtifactScanStatus;
    writes: number;
    reason?: string;
  }> = [
    {
      label: 'verified via sourcify',
      row: { verificationStatus: 'verified', verificationSource: 'sourcify' },
      status: 'already-verified',
      writes: 0,
      reason: 'already verified via sourcify',
    },
    {
      label: 'verified via local-compile',
      row: { verificationStatus: 'verified', verificationSource: 'local-compile' },
      status: 'already-verified',
      writes: 0,
      reason: 'already verified via local-compile',
    },
    {
      label: 'verified via artifact',
      row: { verificationStatus: 'verified', verificationSource: 'artifact' },
      status: 'already-verified',
      writes: 0,
      reason: 'already verified via artifact',
    },
    {
      label: 'verified via manual',
      row: { verificationStatus: 'verified', verificationSource: 'manual' },
      status: 'verified',
      writes: 1,
    },
    {
      label: 'unverified via sourcify',
      row: { verificationStatus: 'unverified', verificationSource: 'sourcify' },
      status: 'verified',
      writes: 1,
    },
    { label: 'no stored row', row: null, status: 'verified', writes: 1 },
  ];

  it.each(rowCases)(
    'handles $label without overwriting stronger provenance',
    async ({ row, status, writes, reason }) => {
      const root = await makeTempDir();
      await buildFoundryProject(root, {
        broadcast: broadcastFile(31337, [
          { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
        ]),
      });
      const fakeStore = createFakeStore(
        row === null ? [] : [{ chainId: 31337, address: DEPLOY_ADDRESS, row }],
      );
      const rpc = createFakeRpc({
        latest: 20_000n,
        code: { [DEPLOY_ADDRESS]: CODE_A_OTHER_METADATA },
      });
      const service = newService({
        dirs: root,
        store: fakeStore.store,
        rpc: rpc.client,
      });

      const summary = await service.scan();

      const item = summary.items[0];
      expect(item?.status).toBe(status);
      expect(item?.chainId).toBe(31337);
      expect(item?.address).toBe(checksumAddress(DEPLOY_ADDRESS));
      expect(item?.tier).toBe('matches-metadata-only');
      if (reason !== undefined) expect(item?.reason).toBe(reason);
      expect(fakeStore.writes).toHaveLength(writes);
      expect(fakeStore.cleared).toHaveLength(writes);
      if (writes === 1) {
        expect(fakeStore.writes[0]).toMatchObject({
          chainId: 31337,
          address: checksumAddress(DEPLOY_ADDRESS),
          input: counterPayload,
          source: 'artifact',
        });
        expect(fakeStore.store.getContractSource).toHaveBeenCalledWith(
          31337,
          checksumAddress(DEPLOY_ADDRESS),
        );
      } else {
        expect(fakeStore.store.getContractSource).not.toHaveBeenCalled();
      }
    },
  );

  it('keeps a verified source when the read-back fails after saving', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    const fakeStore = createFakeStore();
    fakeStore.store.getContractSource = vi.fn(async () => {
      throw new Error('read-back exploded');
    });
    const service = newService({
      dirs: root,
      store: fakeStore.store,
      rpc: createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } }).client,
    });

    const summary = await service.scan();

    expect(summary.items[0]?.status).toBe('verified');
    expect(fakeStore.writes).toHaveLength(1);
    expect(summary.scanError).toBeUndefined();
  });
});

describe('chain matching', () => {
  it('records per-chain RPC failures in chainErrors and names them in unmatched reasons', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [{ contractAddress: DEPLOY_ADDRESS }]),
    });
    const service = newService({
      dirs: root,
      store: createFakeStore().store,
      rpc: createFakeRpc({ failBlockNumber: new Error('connection refused') }).client,
    });

    const summary = await service.scan();

    expect(summary.chainErrors).toEqual([{ chainId: 31337, message: 'connection refused' }]);
    expect(summary.scanError).toBeUndefined();
    expect(summary.items[0]).toMatchObject({ status: 'unmatched' });
    expect(summary.items[0]?.reason).toBe(
      'no matching deployment found on chain(s) 31337; chain errors: 31337: connection refused',
    );
  });

  it('checks user and custom chains and continues past a failing chain client', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root);
    const chain5 = createFakeRpc({ latest: 20_000n });
    const service = newService({
      dirs: root,
      store: createFakeStore().store,
      chainIds: async () => [1, 5],
      rpc: async chainId => {
        if (chainId === 5) return chain5.client;
        if (chainId === 31337) return createFakeRpc({ latest: 20_000n }).client;
        throw new Error(`no rpc for ${chainId}`);
      },
    });

    const summary = await service.scan();

    expect(summary.chainErrors).toEqual([{ chainId: 1, message: 'no rpc for 1' }]);
    expect(summary.items[0]?.reason).toBe(
      'no matching deployment found on chain(s) 31337, 1, 5; chain errors: 1: no rpc for 1',
    );
    expect(chain5.calls.getBlockNumber).toBe(1);
  });

  it('reports a candidate-chain database failure as scanError and still checks chain 31337', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    const service = newService({
      dirs: root,
      store: createFakeStore().store,
      chainIds: async () => {
        throw new Error('rpc config table locked');
      },
      rpc: createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } }).client,
    });

    const summary = await service.scan();

    expect(summary.scanError).toContain('candidate chains could not be read from the database');
    expect(summary.scanError).toContain('rpc config table locked');
    expect(summary.items[0]?.status).toBe('verified');
    expect(summary.items[0]?.chainId).toBe(31337);
  });
});

describe('summary hygiene', () => {
  it('reports invalid JSON as error items, infers kind from the path, and ignores other JSON', async () => {
    const root = await makeTempDir();
    await writeFiles(root, {
      'artifacts/build-info/broken.json': '{ not json',
      'out/Counter.sol/Counter.json': '{ broken',
      'out/X.dbg.json': '{ nope',
      'out/not-an-artifact.json': JSON.stringify({ abi: [] }),
      'package.json': JSON.stringify({ name: 'fixture' }),
      'random.json': JSON.stringify([1, 2, 3]),
    });
    const compile = makeCompile();
    const service = newService({
      dirs: root,
      compile,
      store: createFakeStore().store,
      rpc: createFakeRpc().client,
    });

    const summary = await service.scan();

    expect(summary.counts).toEqual({
      artifacts: 3,
      verified: 0,
      alreadyVerified: 0,
      unmatched: 0,
      skipped: 0,
      errors: 3,
    });
    expect(summary.items.map(item => item.path)).toEqual([
      'artifacts/build-info/broken.json',
      'out/Counter.sol/Counter.json',
      'out/X.dbg.json',
    ]);
    expect(summary.items[0]).toMatchObject({
      dir: root,
      kind: 'hardhat-build-info',
      status: 'error',
    });
    expect(summary.items[0]?.reason).toContain('invalid JSON');
    expect(summary.items[1]).toMatchObject({ kind: 'foundry-artifact', status: 'error' });
    expect(summary.items[2]).toMatchObject({ kind: 'hardhat-build-info', status: 'error' });
    expect(compile).not.toHaveBeenCalled();
  });

  it('records missing dirs and file entries without failing the scan', async () => {
    const root = await makeTempDir();
    const filePath = path.join(root, 'not-a-dir.json');
    await writeFile(filePath, '{}');
    const emptyDir = path.join(root, 'empty');
    await mkdir(emptyDir);
    const missing = path.join(root, 'absent');
    const service = newService({
      dirs: [missing, filePath, emptyDir].join(', '),
      store: createFakeStore().store,
      rpc: createFakeRpc().client,
    });

    const summary = await service.scan();

    expect(summary.configured).toBe(true);
    expect(summary.dirs).toEqual([missing, filePath, emptyDir]);
    expect(summary.missingDirs).toEqual([missing, filePath]);
    expect(summary.items).toEqual([]);
    expect(summary.counts).toEqual({
      artifacts: 0,
      verified: 0,
      alreadyVerified: 0,
      unmatched: 0,
      skipped: 0,
      errors: 0,
    });
    expect(summary.running).toBe(false);
    expect(summary.lastScanAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(summary.durationMs).toEqual(expect.any(Number));
    expect(summary.chainErrors).toEqual([]);
    expect(summary.scanError).toBeUndefined();
  });

  it('surfaces unreadable dirs as scanError without throwing', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const root = await makeTempDir();
    const locked = path.join(root, 'locked');
    await mkdir(locked);
    await chmod(locked, 0o000);
    try {
      const service = newService({
        dirs: locked,
        store: createFakeStore().store,
        rpc: createFakeRpc().client,
      });
      const summary = await service.scan();
      expect(summary.scanError).toContain(`could not read ${locked}`);
      expect(summary.counts).toEqual(emptyArtifactScanSummary().counts);
      expect(summary.running).toBe(false);
    } finally {
      await chmod(locked, 0o755);
    }
  });

  it('caps the shared summary items at 100 while counts cover every item', async () => {
    const root = await makeTempDir();
    const files: Record<string, string> = {};
    for (let index = 0; index < 105; index += 1) {
      files[`out/Counter.sol/Artifact-${String(index).padStart(3, '0')}.dbg.json`] = '{ broken';
    }
    await writeFiles(root, files);
    const service = newService({
      dirs: root,
      store: createFakeStore().store,
      rpc: createFakeRpc().client,
    });

    const summary = await service.scan();

    expect(summary.counts.artifacts).toBe(105);
    expect(summary.counts.errors).toBe(105);
    expect(summary.items).toHaveLength(100);
    const paths = summary.items.map(item => item.path);
    expect(paths).toEqual([...paths].sort((a, b) => a.localeCompare(b)));
    expect(paths[0]).toBe('out/Counter.sol/Artifact-000.dbg.json');
    expect(paths[99]).toBe('out/Counter.sol/Artifact-099.dbg.json');
  });
});

describe('single-flight scanning', () => {
  it('shares one in-flight scan between concurrent callers and reports running', async () => {
    const root = await makeTempDir();
    await buildFoundryProject(root, {
      broadcast: broadcastFile(31337, [
        { contractAddress: DEPLOY_ADDRESS, contractName: 'Counter' },
      ]),
    });
    let release!: (outcome: CompileBatchOutcome) => void;
    const pending = new Promise<CompileBatchOutcome>(resolve => {
      release = resolve;
    });
    const compile = makeCompile(() => pending);
    const fakeStore = createFakeStore();
    const service = newService({
      dirs: root,
      compile,
      store: fakeStore.store,
      rpc: createFakeRpc({ latest: 20_000n, code: { [DEPLOY_ADDRESS]: CODE_A } }).client,
    });

    const first = service.scan();
    const second = service.scan();
    expect(second).toBe(first);
    expect(service.getSummary()).toMatchObject({ configured: true, running: true, dirs: [root] });
    await vi.waitFor(() => expect(compile).toHaveBeenCalledTimes(1));

    release(okOutcome([counterContract()]));
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe(b);
    expect(a.counts.verified).toBe(1);
    expect(service.getSummary().running).toBe(false);
    expect(service.getSummary().lastScanAt).toBe(a.lastScanAt);

    const third = await service.scan();
    expect(third).not.toBe(a);
    expect(third.items).toEqual(a.items);
    expect(compile).toHaveBeenCalledTimes(1);
    expect(fakeStore.writes).toHaveLength(1);
  });
});
