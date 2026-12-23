import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Address } from 'viem';
import { createLogger } from '../server/logger';
import type { VerificationSource } from '../types/contractSource';
import { checksumAddress, isAddressShape } from '../util/address';
import { errorMessage } from '../util/errorHandler';
import { isRecord } from '../util/isRecord';
import {
  CompileVerifyHttpError,
  compileVerifyService,
  compareRuntimeBytecode,
  findUnsafeSourceFilename,
  normalizeStandardJsonInput,
  selectCompiledContract,
  type CompileBatchContract,
  type CompileBatchOutcome,
  type CompileVerificationPayload,
} from './CompileVerifyService';
import { resolveContainedSourcePath } from './IdeService';
import type { ContractSource } from './contractSource/types';

const logger = createLogger('artifact-verify-service');

export const DEFAULT_LOCAL_CHAIN_ID = 31337;
export const MAX_SUMMARY_ITEMS = 100;
export const MAX_FILES_PER_DIR = 2000;
export const MAX_WALK_DEPTH = 6;
export const MAX_ARTIFACT_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_COMPILE_MEMO_ENTRIES = 200;
const MAX_FILE_OUTCOME_ENTRIES = 5000;
const MAX_PROJECT_ROOT_CANDIDATES = 4;
const MAX_CREATION_SCAN_BLOCK = 10_000;
const CREATION_SCAN_WINDOW = 500;
const MAX_CANDIDATES_PER_CHAIN = 100;
const MAX_REMAPPING_HOPS = 8;
const SKIPPED_DIR_NAMES = new Set(['node_modules', '.git']);
const FOUNDRY_SETTINGS_KEYS = [
  'optimizer',
  'evmVersion',
  'viaIR',
  'metadata',
  'remappings',
  'libraries',
  'debug',
  'modelChecker',
] as const;

export type ArtifactScanStatus =
  'verified' | 'already-verified' | 'unmatched' | 'skipped' | 'error';

export type ArtifactScanItem = {
  dir: string;
  path: string;
  kind: 'foundry-artifact' | 'hardhat-build-info';
  contractName: string;
  compilerVersion?: string;
  status: ArtifactScanStatus;
  chainId?: number;
  address?: string;
  tier?: 'exact' | 'matches-metadata-only';
  reason?: string;
};

export type ArtifactScanCounts = {
  artifacts: number;
  verified: number;
  alreadyVerified: number;
  unmatched: number;
  skipped: number;
  errors: number;
};

export type ArtifactScanSummary = {
  configured: boolean;
  dirs: string[];
  missingDirs: string[];
  running: boolean;
  lastScanAt: string | null;
  durationMs: number | null;
  counts: ArtifactScanCounts;
  items: ArtifactScanItem[];
  chainErrors: { chainId: number; message: string }[];
  scanError?: string;
};

export function emptyArtifactScanSummary(): ArtifactScanSummary {
  return {
    configured: false,
    dirs: [],
    missingDirs: [],
    running: false,
    lastScanAt: null,
    durationMs: null,
    counts: { artifacts: 0, verified: 0, alreadyVerified: 0, unmatched: 0, skipped: 0, errors: 0 },
    items: [],
    chainErrors: [],
  };
}

export function parseArtifactDirs(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  return raw
    .split(',')
    .map(entry => entry.trim())
    .filter(entry => entry !== '');
}

export function summarizeItems(items: readonly ArtifactScanItem[]): ArtifactScanCounts {
  const counts: ArtifactScanCounts = {
    artifacts: items.length,
    verified: 0,
    alreadyVerified: 0,
    unmatched: 0,
    skipped: 0,
    errors: 0,
  };
  for (const item of items) {
    if (item.status === 'verified') counts.verified += 1;
    else if (item.status === 'already-verified') counts.alreadyVerified += 1;
    else if (item.status === 'unmatched') counts.unmatched += 1;
    else if (item.status === 'skipped') counts.skipped += 1;
    else counts.errors += 1;
  }
  return counts;
}

export function capSummaryItems(items: readonly ArtifactScanItem[]): ArtifactScanItem[] {
  return [...items]
    .sort(
      (a, b) =>
        a.dir.localeCompare(b.dir) ||
        a.path.localeCompare(b.path) ||
        a.contractName.localeCompare(b.contractName),
    )
    .slice(0, MAX_SUMMARY_ITEMS);
}

export function compileDedupeHash(compilerVersion: string, standardJsonInput: unknown): string {
  return createHash('sha256')
    .update(`${compilerVersion}|${JSON.stringify(standardJsonInput)}`)
    .digest('hex');
}

export type WalkedJsonFile = {
  absolutePath: string;
  relativePath: string;
  mtimeMs: number;
  size: number;
};

export function fileFingerprint(file: {
  absolutePath: string;
  mtimeMs: number;
  size: number;
}): string {
  return `${file.absolutePath}|${file.mtimeMs}|${file.size}`;
}

export async function walkJsonFiles(rootDir: string): Promise<WalkedJsonFile[]> {
  const out: WalkedJsonFile[] = [];
  const visit = async (dir: string, depth: number, relative: string): Promise<void> => {
    if (out.length >= MAX_FILES_PER_DIR || depth > MAX_WALK_DEPTH) return;
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (depth === 1) throw error;
      logger.warn({ err: error, dir }, 'artifact walk skipped an unreadable subdirectory');
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (out.length >= MAX_FILES_PER_DIR) return;
      const childAbs = path.join(dir, entry.name);
      const childRel = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        if (SKIPPED_DIR_NAMES.has(entry.name)) continue;
        await visit(childAbs, depth + 1, childRel);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!entry.name.toLowerCase().endsWith('.json')) continue;
      let info;
      try {
        info = await stat(childAbs);
      } catch {
        continue;
      }
      if (info.size > MAX_ARTIFACT_FILE_BYTES) continue;
      out.push({
        absolutePath: childAbs,
        relativePath: childRel,
        mtimeMs: info.mtimeMs,
        size: info.size,
      });
    }
  };
  await visit(rootDir, 1, '');
  return out;
}

export type FoundryRemapping = { context: string; target: string };

export type FoundryConfig = { src: string; libs: string[]; remappings: string[] };

const DOUBLE_QUOTE = '"';
const SINGLE_QUOTE = String.fromCharCode(39);

const stripTomlComment = (line: string): string => {
  let quote: string | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === DOUBLE_QUOTE || char === SINGLE_QUOTE) {
      quote = char;
    } else if (char === '#') {
      return line.slice(0, index);
    }
  }
  return line;
};

const parseTomlString = (value: string): string | undefined => {
  const match = /^(["'])(.*)\1$/.exec(value.trim());
  return match !== null ? match[2] : undefined;
};

export function parseTomlStringArray(value: string): string[] | undefined {
  const trimmed = value.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return undefined;
  const body = trimmed.slice(1, -1);
  const items: string[] = [];
  for (const match of body.matchAll(/"([^"]*)"|'([^']*)'/g)) {
    items.push(match[1] ?? match[2] ?? '');
  }
  return items;
}

export function parseFoundryToml(text: string): FoundryConfig {
  const config: FoundryConfig = { src: 'src', libs: ['lib'], remappings: [] };
  let section = '';
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = stripTomlComment(lines[index] ?? '').trim();
    if (line === '') continue;
    const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
    if (sectionMatch !== null) {
      section = (sectionMatch[1] ?? '').trim();
      continue;
    }
    if (section !== '' && section !== 'profile.default') continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (key !== 'src' && key !== 'libs' && key !== 'remappings') continue;
    let value = line.slice(eq + 1).trim();
    if (value.startsWith('[') && !value.endsWith(']')) {
      while (index + 1 < lines.length) {
        index += 1;
        const continuation = stripTomlComment(lines[index] ?? '').trim();
        value = `${value} ${continuation}`;
        if (continuation.endsWith(']')) break;
      }
    }
    if (key === 'src') {
      const parsed = parseTomlString(value);
      if (parsed !== undefined && parsed !== '') config.src = parsed;
    } else {
      const parsed = parseTomlStringArray(value);
      if (parsed === undefined) continue;
      if (key === 'libs') config.libs = parsed;
      else config.remappings = parsed;
    }
  }
  return config;
}

export function parseRemapping(entry: string): FoundryRemapping | undefined {
  const eq = entry.indexOf('=');
  if (eq <= 0) return undefined;
  let context = entry.slice(0, eq).trim();
  if (context.startsWith(':')) context = context.slice(1);
  const target = entry.slice(eq + 1).trim();
  if (context === '' || target === '') return undefined;
  return { context, target };
}

const parseRemappingEntries = (raw: unknown): FoundryRemapping[] => {
  if (!Array.isArray(raw)) return [];
  const out: FoundryRemapping[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const parsed = parseRemapping(entry);
    if (parsed !== undefined) out.push(parsed);
  }
  return out;
};

export function parseRemappingsText(text: string): FoundryRemapping[] {
  const out: FoundryRemapping[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const parsed = parseRemapping(line);
    if (parsed !== undefined) out.push(parsed);
  }
  return out;
}

export function sortRemappings(entries: readonly FoundryRemapping[]): FoundryRemapping[] {
  return [...entries].sort((a, b) => b.context.length - a.context.length);
}

export function applyRemappings(key: string, remappings: readonly FoundryRemapping[]): string {
  let current = key;
  for (let hop = 0; hop < MAX_REMAPPING_HOPS; hop += 1) {
    let hit: FoundryRemapping | undefined;
    for (const entry of remappings) {
      if (current.startsWith(entry.context)) {
        hit = entry;
        break;
      }
    }
    if (hit === undefined) break;
    const next = `${hit.target}${current.slice(hit.context.length)}`;
    if (next === current) break;
    current = next;
  }
  return current;
}

type FoundryMetadata = {
  compilerVersion: string;
  settings: Record<string, unknown>;
  sources: Record<string, unknown>;
};

export type FoundryArtifact = {
  kind: 'foundry-artifact';
  compilerVersion: string;
  metadata: FoundryMetadata;
  deployedObject: string;
  linkReferences: unknown;
  compilationTarget: { file: string; name: string } | undefined;
};

export type HardhatBuildInfo = {
  kind: 'hardhat-build-info';
  compilerVersion: string;
  input: unknown;
};

export type ClassifiedArtifact = FoundryArtifact | HardhatBuildInfo;

const asTrimmedString = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const stripLeadingV = (version: string): string =>
  version.startsWith('v') || version.startsWith('V') ? version.slice(1) : version;

const hasEntries = (value: unknown): boolean => isRecord(value) && Object.keys(value).length > 0;

const parseCompilationTarget = (raw: unknown): { file: string; name: string } | undefined => {
  if (!isRecord(raw)) return undefined;
  for (const [file, name] of Object.entries(raw)) {
    if (typeof name === 'string' && name !== '') return { file, name };
  }
  return undefined;
};

export function parseFoundryMetadata(raw: unknown): FoundryMetadata | null {
  let candidate: unknown = raw;
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  if (!isRecord(candidate)) return null;
  const compiler = candidate.compiler;
  const version = isRecord(compiler) ? asTrimmedString(compiler.version) : undefined;
  if (version === undefined) return null;
  if (!isRecord(candidate.settings) || !isRecord(candidate.sources)) return null;
  return {
    compilerVersion: stripLeadingV(version),
    settings: candidate.settings,
    sources: candidate.sources,
  };
}

const mergeLinkReferences = (first: unknown, second: unknown): Record<string, unknown> => ({
  ...(isRecord(first) ? first : {}),
  ...(isRecord(second) ? second : {}),
});

export function classifyArtifactJson(raw: unknown): ClassifiedArtifact | null {
  if (!isRecord(raw)) return null;
  const input = raw.input;
  if (isRecord(input) && input.language === 'Solidity' && isRecord(input.sources)) {
    const version = asTrimmedString(raw.solcLongVersion) ?? asTrimmedString(raw.solcVersion);
    if (version !== undefined) {
      return { kind: 'hardhat-build-info', compilerVersion: stripLeadingV(version), input };
    }
  }
  if (!Array.isArray(raw.abi)) return null;
  const deployed = raw.deployedBytecode;
  if (!isRecord(deployed) || typeof deployed.object !== 'string') return null;
  const metadata =
    parseFoundryMetadata(raw.metadata) ?? parseFoundryMetadata(raw.rawMetadata) ?? null;
  if (metadata === null) return null;
  return {
    kind: 'foundry-artifact',
    compilerVersion: metadata.compilerVersion,
    metadata,
    deployedObject: deployed.object,
    linkReferences: mergeLinkReferences(
      deployed.linkReferences,
      isRecord(raw.bytecode) ? raw.bytecode.linkReferences : undefined,
    ),
    compilationTarget: parseCompilationTarget(metadata.settings.compilationTarget),
  };
}

export function foundrySkipReason(artifact: FoundryArtifact): string | undefined {
  if (artifact.deployedObject === '' || artifact.deployedObject === '0x') {
    return 'no deployed bytecode (abstract contract or interface)';
  }
  if (hasEntries(artifact.linkReferences)) {
    return 'needs library linking (link references present)';
  }
  return undefined;
}

export function buildFoundryStandardJsonInput(
  sources: Record<string, { content: string }>,
  settings: Record<string, unknown>,
): {
  language: 'Solidity';
  sources: Record<string, { content: string }>;
  settings: Record<string, unknown>;
} {
  const allowed: Record<string, unknown> = {};
  for (const key of FOUNDRY_SETTINGS_KEYS) {
    const value = settings[key];
    if (value !== undefined) allowed[key] = value;
  }
  return { language: 'Solidity', sources, settings: allowed };
}

const isSafeRelativeKey = (key: string): boolean =>
  key !== '' &&
  !path.isAbsolute(key) &&
  !path.win32.isAbsolute(key) &&
  !key.split(/[\\/]/).includes('..');

const unsafeKeyReason = (key: string): string =>
  `source path rejected: "${key}" (absolute paths and '..' segments are refused)`;

const assertSafeRelativeKey = (key: string): void => {
  if (!isSafeRelativeKey(key)) throw new Error(unsafeKeyReason(key));
};

const pathExists = async (candidate: string): Promise<boolean> => {
  try {
    await stat(candidate);
    return true;
  } catch {
    return false;
  }
};

const isEnoentError = (error: unknown): boolean => isRecord(error) && error.code === 'ENOENT';

export type FoundryProject = {
  root: string;
  srcDir: string;
  remappings: FoundryRemapping[];
};

const findFoundryRoot = async (startDir: string): Promise<string | null> => {
  let current = startDir;
  for (let level = 0; level < MAX_PROJECT_ROOT_CANDIDATES; level += 1) {
    try {
      const info = await stat(path.join(current, 'foundry.toml'));
      if (info.isFile()) return current;
    } catch {
      // Keep walking up toward the project root.
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
};

const trimTrailingSlashes = (value: string): string => value.replace(/\/+$/, '');

const collectLibRemappings = async (
  root: string,
  libDirs: readonly string[],
): Promise<FoundryRemapping[]> => {
  const out: FoundryRemapping[] = [];
  for (const lib of libDirs) {
    if (!isSafeRelativeKey(lib)) {
      logger.warn({ root, lib }, 'foundry.toml libs entry rejected (outside the project root)');
      continue;
    }
    const libPath = resolveContainedSourcePath(root, lib);
    let entries: Dirent[];
    try {
      entries = await readdir(libPath, { withFileTypes: true });
    } catch {
      continue;
    }
    const base = trimTrailingSlashes(lib);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const hasSrc = await pathExists(path.join(libPath, entry.name, 'src'));
      out.push({
        context: `${entry.name}/`,
        target: hasSrc ? `${base}/${entry.name}/src/` : `${base}/${entry.name}/`,
      });
    }
  }
  return out;
};

export async function loadFoundryProject(artifactDir: string): Promise<FoundryProject> {
  const root = await findFoundryRoot(artifactDir);
  if (root === null) throw new Error(`foundry.toml not found above ${artifactDir}`);
  const config = parseFoundryToml(await readFile(path.join(root, 'foundry.toml'), 'utf8'));
  let remappingsText = '';
  try {
    remappingsText = await readFile(path.join(root, 'remappings.txt'), 'utf8');
  } catch {
    // remappings.txt is optional.
  }
  const remappings = sortRemappings([
    ...parseRemappingEntries(config.remappings),
    ...parseRemappingsText(remappingsText),
    ...(await collectLibRemappings(root, config.libs)),
  ]);
  const srcDir = isSafeRelativeKey(config.src) ? trimTrailingSlashes(config.src) : 'src';
  return { root, srcDir, remappings };
}

const sourceKeyCandidates = (srcDir: string, key: string): string[] => {
  const candidates = [key];
  if (srcDir !== '' && srcDir !== '.' && !key.startsWith(`${srcDir}/`)) {
    candidates.push(`${srcDir}/${key}`);
  }
  return candidates;
};

const locateSourceFile = async (
  project: FoundryProject,
  key: string,
  remappings: readonly FoundryRemapping[],
): Promise<string> => {
  assertSafeRelativeKey(key);
  const remapped = applyRemappings(key, remappings);
  assertSafeRelativeKey(remapped);
  const candidates = sourceKeyCandidates(project.srcDir, key);
  if (remapped !== key) candidates.push(...sourceKeyCandidates(project.srcDir, remapped));
  const tried: string[] = [];
  for (const candidate of new Set(candidates)) {
    const absolute = resolveContainedSourcePath(project.root, candidate);
    if (await pathExists(absolute)) return absolute;
    tried.push(candidate);
  }
  const detail = tried.length > 0 ? ` (tried ${tried.join(', ')})` : '';
  throw new Error(`source not found: ${key}${detail}`);
};

export type ResolvedFoundrySources =
  { ok: true; sources: Record<string, { content: string }> } | { ok: false; reason: string };

export async function resolveFoundryArtifactSources(
  project: FoundryProject,
  artifact: FoundryArtifact,
): Promise<ResolvedFoundrySources> {
  const keys = Object.keys(artifact.metadata.sources).sort();
  if (keys.length === 0) return { ok: false, reason: 'artifact metadata lists no sources' };
  const remappings = sortRemappings([
    ...parseRemappingEntries(artifact.metadata.settings.remappings),
    ...project.remappings,
  ]);
  const sources: Record<string, { content: string }> = {};
  for (const key of keys) {
    let resolved: string;
    try {
      resolved = await locateSourceFile(project, key, remappings);
    } catch (error) {
      return { ok: false, reason: errorMessage(error, 'source not found') };
    }
    try {
      const info = await stat(resolved);
      if (info.size > MAX_ARTIFACT_FILE_BYTES) {
        return { ok: false, reason: `source too large: ${key} (${info.size} bytes)` };
      }
      sources[key] = { content: await readFile(resolved, 'utf8') };
    } catch (error) {
      return { ok: false, reason: `could not read source ${key}: ${errorMessage(error)}` };
    }
  }
  return { ok: true, sources };
}

export type ArtifactRpcClient = {
  getBlockNumber(): Promise<bigint>;
  getCode(args: { address: Address }): Promise<string>;
  getBlock(args: {
    blockNumber: bigint;
    includeTransactions: true;
  }): Promise<{ transactions: readonly { hash: Address; to: Address | null }[] } | null>;
  getTransactionReceipt(args: {
    hash: Address;
  }): Promise<{ contractAddress: Address | null } | null>;
};

export type ArtifactSourceStore = {
  getStoredSource(chainId: number, address: Address): Promise<ContractSource | null>;
  clearCache(chainId: number, address: Address): Promise<void>;
  saveLocalCompileVerification(
    chainId: number,
    address: Address,
    input: CompileVerificationPayload,
    verificationSource: 'artifact',
  ): Promise<unknown>;
  getContractSource(chainId: number, address: Address): Promise<ContractSource | null>;
};

export type ArtifactVerifyDeps = {
  compile?: (input: {
    compilerVersion: string;
    standardJsonInput: unknown;
  }) => Promise<CompileBatchOutcome>;
  sourceStore?: ArtifactSourceStore;
  getRpcClient?: (chainId: number) => Promise<ArtifactRpcClient>;
  readCandidateChainIds?: () => Promise<number[]>;
  artifactDirsEnv?: () => string | undefined;
  cwd?: () => string;
};

type ArtifactCompileOutcome = CompileBatchOutcome | { ok: false; kind: 'error'; message: string };

type LocatedArtifact = {
  dir: string;
  relativePath: string;
  absolutePath: string;
  absoluteDir: string;
  fingerprint: string;
  classified: ClassifiedArtifact;
};

type CachedContractOutcome = {
  item: ArtifactScanItem;
  chainId: number;
  address: Address;
};

type CachedArtifactOutcome =
  | { kind: 'skipped'; item: ArtifactScanItem }
  | { kind: 'contracts'; contracts: CachedContractOutcome[] };

type ChainMatch = { chainId: number; address: Address; tier: 'exact' | 'matches-metadata-only' };

type BroadcastDeployment = {
  chain: number;
  address: Address;
  contractName: string | undefined;
};

type CandidateAddress = { address: Address; names: Set<string> };

type ChainScanState = {
  chainId: number;
  client: ArtifactRpcClient;
  candidates: Promise<CandidateAddress[]> | null;
  code: Map<string, Promise<string | null>>;
};

type ScanState = {
  dirs: string[];
  missingDirs: string[];
  chainErrors: { chainId: number; message: string }[];
  scanErrors: string[];
  projectRoots: Set<string>;
  candidateChains: Promise<number[]> | null;
  chains: Map<number, Promise<ChainScanState | null>>;
  broadcasts: Map<string, Promise<BroadcastDeployment[]>>;
  foundryProjects: Map<string, Promise<FoundryProject>>;
};

const newScanState = (dirs: string[]): ScanState => ({
  dirs,
  missingDirs: [],
  chainErrors: [],
  scanErrors: [],
  projectRoots: new Set(),
  candidateChains: null,
  chains: new Map(),
  broadcasts: new Map(),
  foundryProjects: new Map(),
});

const PRESERVING_SOURCES: readonly VerificationSource[] = ['artifact', 'local-compile', 'sourcify'];

const isPreservingSource = (source: VerificationSource): boolean =>
  PRESERVING_SOURCES.includes(source);

const alreadyVerifiedReason = (source: VerificationSource): string => {
  if (source === 'sourcify') return 'already verified via sourcify';
  if (source === 'local-compile') return 'already verified via local-compile';
  return 'already verified via artifact';
};

const tierReason = (tier: ChainMatch['tier']): string =>
  tier === 'exact'
    ? 'runtime bytecode matches the on-chain code exactly'
    : 'runtime bytecode matches the on-chain code after metadata strip';

const artifactLabel = (relativePath: string): string => {
  const name = path.basename(relativePath, '.json');
  const parent = path.basename(path.dirname(relativePath));
  return parent !== '' && parent !== '.' ? `${parent}:${name}` : name;
};

const compileFailureReason = (outcome: ArtifactCompileOutcome): string => {
  if (outcome.ok) return '';
  if (outcome.kind !== 'compile_error') return outcome.message;
  const first = outcome.errors[0] ?? 'unknown error';
  const line = first.split('\n').find(entry => entry.trim() !== '') ?? 'unknown error';
  return outcome.errors.length > 1
    ? `compile failed (${outcome.errors.length} errors): ${line}`
    : `compile failed: ${line}`;
};

const selectFoundryContract = (
  contracts: CompileBatchContract[],
  foundry: FoundryArtifact,
  relativePath: string,
): CompileBatchContract => {
  const target = foundry.compilationTarget;
  if (target !== undefined) {
    try {
      return selectCompiledContract(contracts, `${target.file}:${target.name}`);
    } catch (error) {
      if (!(error instanceof CompileVerifyHttpError) || error.code !== 'unknown_contract') {
        throw error;
      }
      return selectCompiledContract(contracts, target.name);
    }
  }
  return selectCompiledContract(contracts, path.basename(relativePath, '.json'));
};

const inferredContractName = (artifact: LocatedArtifact): string => {
  if (artifact.classified.kind === 'foundry-artifact') {
    const target = artifact.classified.compilationTarget;
    if (target !== undefined) return `${target.file}:${target.name}`;
    return artifactLabel(artifact.relativePath);
  }
  return path.basename(artifact.relativePath, '.json');
};

const toChainId = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
};

export class ArtifactVerifyService {
  private readonly deps: ArtifactVerifyDeps;
  private inFlight: Promise<ArtifactScanSummary> | null = null;
  private lastSummary: ArtifactScanSummary | null = null;
  private readonly compileMemo = new Map<string, Promise<ArtifactCompileOutcome>>();
  private readonly fileOutcomes = new Map<string, CachedArtifactOutcome>();
  private importedStore: ArtifactSourceStore | null = null;

  constructor(deps: ArtifactVerifyDeps = {}) {
    this.deps = deps;
  }

  private configuredDirs(): string[] {
    return parseArtifactDirs(this.deps.artifactDirsEnv?.() ?? process.env.ARTIFACT_DIRS);
  }

  getSummary(): ArtifactScanSummary {
    const dirs = this.configuredDirs();
    if (dirs.length === 0) return emptyArtifactScanSummary();
    const running = this.inFlight !== null;
    if (this.lastSummary !== null) return { ...this.lastSummary, running };
    return { ...emptyArtifactScanSummary(), configured: true, dirs, running };
  }

  scan(): Promise<ArtifactScanSummary> {
    if (this.inFlight !== null) return this.inFlight;
    const run = this.runScan().finally(() => {
      if (this.inFlight === run) this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  async startupScan(): Promise<void> {
    if (this.configuredDirs().length === 0) return;
    try {
      await this.scan();
    } catch (error) {
      logger.error({ err: error }, 'startup artifact scan failed');
    }
  }

  private async runScan(): Promise<ArtifactScanSummary> {
    const dirs = this.configuredDirs();
    if (dirs.length === 0) return emptyArtifactScanSummary();
    const startedAtMs = Date.now();
    const state = newScanState(dirs);
    const items: ArtifactScanItem[] = [];
    try {
      await this.collectAndEvaluate(state, items);
    } catch (error) {
      state.scanErrors.push(errorMessage(error, 'unknown error'));
      logger.error({ err: error }, 'artifact scan failed');
    }
    const durationMs = Date.now() - startedAtMs;
    const summary: ArtifactScanSummary = {
      configured: true,
      dirs,
      missingDirs: state.missingDirs,
      running: false,
      lastScanAt: new Date(startedAtMs).toISOString(),
      durationMs,
      counts: summarizeItems(items),
      items: capSummaryItems(items),
      chainErrors: state.chainErrors,
      ...(state.scanErrors.length > 0 ? { scanError: state.scanErrors.join('; ') } : {}),
    };
    if (summary.scanError !== undefined) {
      logger.warn(
        { scanError: summary.scanError },
        'artifact scan completed with directory errors',
      );
    }
    logger.info(
      {
        dirs,
        counts: summary.counts,
        durationMs,
        chainErrors: summary.chainErrors.length,
        missingDirs: summary.missingDirs,
      },
      'artifact scan finished',
    );
    this.lastSummary = summary;
    return summary;
  }

  private async collectAndEvaluate(state: ScanState, items: ArtifactScanItem[]): Promise<void> {
    const artifacts: LocatedArtifact[] = [];
    for (const dir of state.dirs) {
      const absDir = path.resolve(this.deps.cwd?.() ?? process.cwd(), dir);
      try {
        const info = await stat(absDir);
        if (!info.isDirectory()) {
          state.missingDirs.push(dir);
          continue;
        }
      } catch (error) {
        state.missingDirs.push(dir);
        if (!isEnoentError(error)) {
          state.scanErrors.push(`could not inspect ${dir}: ${errorMessage(error)}`);
          logger.warn({ err: error, dir }, 'artifact dir could not be inspected');
        }
        continue;
      }
      let files: WalkedJsonFile[];
      try {
        files = await walkJsonFiles(absDir);
      } catch (error) {
        state.scanErrors.push(`could not read ${dir}: ${errorMessage(error)}`);
        logger.warn({ err: error, dir }, 'artifact dir could not be read');
        continue;
      }
      for (const file of files) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(await readFile(file.absolutePath, 'utf8'));
        } catch (error) {
          items.push({
            dir,
            path: file.relativePath,
            kind: inferKindFromPath(file.relativePath),
            contractName: artifactLabel(file.relativePath),
            status: 'error',
            reason: `invalid JSON: ${errorMessage(error, 'parse failed')}`,
          });
          continue;
        }
        const classified = classifyArtifactJson(parsed);
        if (classified === null) continue;
        artifacts.push({
          dir,
          relativePath: file.relativePath,
          absolutePath: file.absolutePath,
          absoluteDir: absDir,
          fingerprint: fileFingerprint(file),
          classified,
        });
      }
    }
    await this.warmFoundryProjects(state, artifacts);
    for (const artifact of artifacts) {
      let produced: ArtifactScanItem[];
      try {
        produced = await this.processArtifact(state, artifact);
      } catch (error) {
        produced = [this.baseItem(artifact, 'error', errorMessage(error, 'unknown error'))];
      }
      for (const item of produced) items.push(item);
    }
  }

  private baseItem(
    artifact: LocatedArtifact,
    status: ArtifactScanStatus,
    reason?: string,
  ): ArtifactScanItem {
    return {
      dir: artifact.dir,
      path: artifact.relativePath,
      kind: artifact.classified.kind,
      contractName: inferredContractName(artifact),
      compilerVersion: artifact.classified.compilerVersion,
      status,
      ...(reason !== undefined ? { reason } : {}),
    };
  }

  private async warmFoundryProjects(
    state: ScanState,
    artifacts: readonly LocatedArtifact[],
  ): Promise<void> {
    const dirs = new Set<string>();
    for (const artifact of artifacts) {
      if (artifact.classified.kind !== 'foundry-artifact') continue;
      if (foundrySkipReason(artifact.classified) !== undefined) continue;
      dirs.add(artifact.absoluteDir);
    }
    for (const absDir of [...dirs].sort()) {
      try {
        const project = await this.foundryProjectFor(state, absDir);
        state.projectRoots.add(project.root);
      } catch {
        // Project resolution failures surface as per-artifact error items during evaluation.
      }
    }
  }

  private async processArtifact(
    state: ScanState,
    artifact: LocatedArtifact,
  ): Promise<ArtifactScanItem[]> {
    const cached = this.fileOutcomes.get(artifact.fingerprint);
    if (cached !== undefined) {
      this.fileOutcomes.delete(artifact.fingerprint);
      this.fileOutcomes.set(artifact.fingerprint, cached);
      const confirmed = await this.confirmCachedOutcome(cached);
      if (confirmed !== null) return confirmed;
    }
    const evaluated = await this.evaluateArtifact(state, artifact);
    if (evaluated.cache !== null) this.rememberFileOutcome(artifact.fingerprint, evaluated.cache);
    return evaluated.items;
  }

  private rememberFileOutcome(fingerprint: string, outcome: CachedArtifactOutcome): void {
    this.fileOutcomes.delete(fingerprint);
    this.fileOutcomes.set(fingerprint, outcome);
    while (this.fileOutcomes.size > MAX_FILE_OUTCOME_ENTRIES) {
      const oldest = this.fileOutcomes.keys().next().value;
      if (oldest === undefined) break;
      this.fileOutcomes.delete(oldest);
    }
  }

  private async confirmCachedOutcome(
    cached: CachedArtifactOutcome,
  ): Promise<ArtifactScanItem[] | null> {
    if (cached.kind === 'skipped') return [cached.item];
    const confirmed: ArtifactScanItem[] = [];
    for (const entry of cached.contracts) {
      let stored: ContractSource | null;
      try {
        stored = await this.readStoredSource(entry.chainId, entry.address);
      } catch {
        return null;
      }
      const source =
        stored !== null && stored.verificationStatus === 'verified'
          ? stored.verificationSource
          : null;
      if (source === null || !isPreservingSource(source)) return null;
      if (source === 'artifact' && entry.item.status === 'verified') {
        confirmed.push(entry.item);
      } else {
        confirmed.push({
          ...entry.item,
          status: 'already-verified',
          reason: alreadyVerifiedReason(source),
        });
      }
    }
    return confirmed;
  }

  private async evaluateArtifact(
    state: ScanState,
    artifact: LocatedArtifact,
  ): Promise<{ items: ArtifactScanItem[]; cache: CachedArtifactOutcome | null }> {
    try {
      if (artifact.classified.kind === 'foundry-artifact') {
        return await this.evaluateFoundryArtifact(state, artifact, artifact.classified);
      }
      return await this.evaluateHardhatArtifact(state, artifact, artifact.classified);
    } catch (error) {
      return {
        items: [this.baseItem(artifact, 'error', errorMessage(error, 'unknown error'))],
        cache: null,
      };
    }
  }

  private async evaluateFoundryArtifact(
    state: ScanState,
    artifact: LocatedArtifact,
    foundry: FoundryArtifact,
  ): Promise<{ items: ArtifactScanItem[]; cache: CachedArtifactOutcome | null }> {
    const skipReason = foundrySkipReason(foundry);
    if (skipReason !== undefined) {
      const item = this.baseItem(artifact, 'skipped', skipReason);
      return { items: [item], cache: { kind: 'skipped', item } };
    }
    const project = await this.foundryProjectFor(state, artifact.absoluteDir);
    const resolved = await resolveFoundryArtifactSources(project, foundry);
    if (!resolved.ok) {
      return { items: [this.baseItem(artifact, 'error', resolved.reason)], cache: null };
    }
    const standardInput = buildFoundryStandardJsonInput(
      resolved.sources,
      foundry.metadata.settings,
    );
    const validation = normalizeStandardJsonInput(standardInput);
    if (!validation.ok) {
      return { items: [this.baseItem(artifact, 'error', validation.message)], cache: null };
    }
    const outcome = await this.compileOnce(foundry.compilerVersion, validation.input);
    if (!outcome.ok) {
      return {
        items: [this.baseItem(artifact, 'error', compileFailureReason(outcome))],
        cache: null,
      };
    }
    let contract: CompileBatchContract;
    try {
      contract = selectFoundryContract(outcome.contracts, foundry, artifact.relativePath);
    } catch (error) {
      return {
        items: [this.baseItem(artifact, 'error', errorMessage(error, 'contract selection failed'))],
        cache: null,
      };
    }
    const runtimeBytecode = contract.runtimeBytecode;
    if (runtimeBytecode === null) {
      return {
        items: [
          this.baseItem(
            artifact,
            'error',
            `Contract "${contract.key}" compiled without runtime bytecode (abstract contracts and interfaces have none)`,
          ),
        ],
        cache: null,
      };
    }
    const settled = await this.settleContract(
      state,
      { ...this.baseItem(artifact, 'error'), contractName: contract.key },
      contract,
      runtimeBytecode,
    );
    return { items: [settled.item], cache: settled.cache };
  }

  private async evaluateHardhatArtifact(
    state: ScanState,
    artifact: LocatedArtifact,
    hardhat: HardhatBuildInfo,
  ): Promise<{ items: ArtifactScanItem[]; cache: CachedArtifactOutcome | null }> {
    const validation = normalizeStandardJsonInput(hardhat.input);
    if (!validation.ok) {
      return { items: [this.baseItem(artifact, 'error', validation.message)], cache: null };
    }
    const unsafe = findUnsafeSourceFilename(
      Object.keys(validation.input.sources).map(filename => ({ filename })),
    );
    if (unsafe !== undefined) {
      return { items: [this.baseItem(artifact, 'error', unsafeKeyReason(unsafe))], cache: null };
    }
    const outcome = await this.compileOnce(hardhat.compilerVersion, validation.input);
    if (!outcome.ok) {
      return {
        items: [this.baseItem(artifact, 'error', compileFailureReason(outcome))],
        cache: null,
      };
    }
    const withRuntime = outcome.contracts.flatMap(contract =>
      contract.runtimeBytecode === null
        ? []
        : [{ contract, runtimeBytecode: contract.runtimeBytecode }],
    );
    if (withRuntime.length === 0) {
      return { items: [], cache: null };
    }
    const items: ArtifactScanItem[] = [];
    const matched: CachedContractOutcome[] = [];
    let allMatched = true;
    for (const { contract, runtimeBytecode } of withRuntime) {
      const settled = await this.settleContract(
        state,
        { ...this.baseItem(artifact, 'error'), contractName: contract.key },
        contract,
        runtimeBytecode,
      );
      items.push(settled.item);
      const entry = settled.cache?.kind === 'contracts' ? settled.cache.contracts[0] : undefined;
      if (entry === undefined) allMatched = false;
      else matched.push(entry);
    }
    return { items, cache: allMatched ? { kind: 'contracts', contracts: matched } : null };
  }

  private async settleContract(
    state: ScanState,
    base: ArtifactScanItem,
    contract: CompileBatchContract,
    runtimeBytecode: string,
  ): Promise<{ item: ArtifactScanItem; cache: CachedArtifactOutcome | null }> {
    const match = await this.findDeployment(state, runtimeBytecode, contract.name);
    if (match === null) {
      const chainIds = await this.candidateChainIds(state);
      return {
        item: {
          ...base,
          status: 'unmatched',
          reason: this.unmatchedReason(state, chainIds),
        },
        cache: null,
      };
    }
    const address = checksumAddress(match.address);
    const stored = await this.readStoredSource(match.chainId, address);
    const existingSource =
      stored !== null && stored.verificationStatus === 'verified'
        ? stored.verificationSource
        : null;
    if (existingSource !== null && isPreservingSource(existingSource)) {
      const item: ArtifactScanItem = {
        ...base,
        status: 'already-verified',
        chainId: match.chainId,
        address,
        tier: match.tier,
        reason: alreadyVerifiedReason(existingSource),
      };
      return {
        item,
        cache: { kind: 'contracts', contracts: [{ item, chainId: match.chainId, address }] },
      };
    }
    await this.writeVerifiedSource(match.chainId, address, contract.saved);
    const item: ArtifactScanItem = {
      ...base,
      status: 'verified',
      chainId: match.chainId,
      address,
      tier: match.tier,
      reason: tierReason(match.tier),
    };
    return {
      item,
      cache: { kind: 'contracts', contracts: [{ item, chainId: match.chainId, address }] },
    };
  }

  private unmatchedReason(state: ScanState, chainIds: readonly number[]): string {
    const tried = chainIds.join(', ');
    const errors =
      state.chainErrors.length > 0
        ? `; chain errors: ${state.chainErrors.map(entry => `${entry.chainId}: ${entry.message}`).join('; ')}`
        : '';
    return `no matching deployment found on chain(s) ${tried}${errors}`;
  }

  private async compileOnce(
    compilerVersion: string,
    standardJsonInput: unknown,
  ): Promise<ArtifactCompileOutcome> {
    const key = compileDedupeHash(compilerVersion, standardJsonInput);
    const existing = this.compileMemo.get(key);
    if (existing !== undefined) {
      this.compileMemo.delete(key);
      this.compileMemo.set(key, existing);
      return existing;
    }
    const compile =
      this.deps.compile ??
      ((input: { compilerVersion: string; standardJsonInput: unknown }) =>
        compileVerifyService.compileForVerification(input));
    const promise = compile({ compilerVersion, standardJsonInput }).then(
      (outcome): ArtifactCompileOutcome => outcome,
      (error): ArtifactCompileOutcome => {
        if (this.compileMemo.get(key) === promise) this.compileMemo.delete(key);
        return { ok: false, kind: 'error', message: errorMessage(error, 'unknown error') };
      },
    );
    this.compileMemo.set(key, promise);
    while (this.compileMemo.size > MAX_COMPILE_MEMO_ENTRIES) {
      const oldest = this.compileMemo.keys().next().value;
      if (oldest === undefined) break;
      this.compileMemo.delete(oldest);
    }
    return promise;
  }

  private foundryProjectFor(state: ScanState, absDir: string): Promise<FoundryProject> {
    const existing = state.foundryProjects.get(absDir);
    if (existing !== undefined) return existing;
    const promise = loadFoundryProject(absDir);
    state.foundryProjects.set(absDir, promise);
    return promise;
  }

  private async resolveRpcClient(chainId: number): Promise<ArtifactRpcClient> {
    if (this.deps.getRpcClient !== undefined) return this.deps.getRpcClient(chainId);
    const { rpcManager } = await import('./RpcManager');
    const client = await rpcManager.getClient(chainId);
    return {
      getBlockNumber: () => client.getBlockNumber(),
      getCode: async ({ address }) => (await client.getCode({ address })) ?? '0x',
      getBlock: async ({ blockNumber }) => {
        const block = await client.getBlock({ blockNumber, includeTransactions: true });
        return {
          transactions: block.transactions.map(tx => ({ hash: tx.hash, to: tx.to })),
        };
      },
      getTransactionReceipt: async ({ hash }) => {
        const receipt = await client.getTransactionReceipt({ hash });
        return { contractAddress: receipt.contractAddress ?? null };
      },
    };
  }

  private async resolveSourceStore(): Promise<ArtifactSourceStore> {
    if (this.deps.sourceStore !== undefined) return this.deps.sourceStore;
    if (this.importedStore === null) {
      const { contractSourceService } = await import('./ContractSourceService');
      this.importedStore = contractSourceService;
    }
    return this.importedStore;
  }

  private async readStoredSource(
    chainId: number,
    address: Address,
  ): Promise<ContractSource | null> {
    const store = await this.resolveSourceStore();
    return store.getStoredSource(chainId, address);
  }

  private async writeVerifiedSource(
    chainId: number,
    address: Address,
    saved: CompileVerificationPayload,
  ): Promise<void> {
    const store = await this.resolveSourceStore();
    await store.clearCache(chainId, address);
    await store.saveLocalCompileVerification(chainId, address, saved, 'artifact');
    try {
      const fresh = await store.getContractSource(chainId, address);
      if (fresh === null) {
        logger.warn(
          { chainId, address },
          'Artifact verification read-back returned no source; the verified source was saved',
        );
      }
    } catch (error) {
      logger.warn(
        { err: error, chainId, address },
        'Artifact verification read-back failed; the verified source was saved',
      );
    }
  }

  private async candidateChainIds(state: ScanState): Promise<number[]> {
    if (state.candidateChains !== null) return state.candidateChains;
    state.candidateChains = this.loadCandidateChainIds(state);
    return state.candidateChains;
  }

  private async loadCandidateChainIds(state: ScanState): Promise<number[]> {
    const others = new Set<number>();
    const add = (value: unknown): void => {
      const chainId = toChainId(value);
      if (chainId !== null && chainId !== DEFAULT_LOCAL_CHAIN_ID) others.add(chainId);
    };
    const failure = (error: unknown): void => {
      const message = `candidate chains could not be read from the database (${errorMessage(error, 'unknown error')}); only chain ${DEFAULT_LOCAL_CHAIN_ID} was checked`;
      state.scanErrors.push(message);
      logger.warn(
        { err: error },
        'artifact scan could not read candidate chains from the database',
      );
    };
    if (this.deps.readCandidateChainIds !== undefined) {
      try {
        for (const chainId of await this.deps.readCandidateChainIds()) add(chainId);
      } catch (error) {
        failure(error);
      }
    } else {
      try {
        const { db, userRpcConfigs, customChains } = await import('../database/init');
        const [rpcRows, customRows] = await Promise.all([
          db.select({ chainId: userRpcConfigs.chainId }).from(userRpcConfigs),
          db.select({ chainId: customChains.chainId }).from(customChains),
        ]);
        for (const row of rpcRows) add(row.chainId);
        for (const row of customRows) add(row.chainId);
      } catch (error) {
        failure(error);
      }
    }
    return [DEFAULT_LOCAL_CHAIN_ID, ...[...others].sort((a, b) => a - b)];
  }

  private async chainFor(state: ScanState, chainId: number): Promise<ChainScanState | null> {
    const existing = state.chains.get(chainId);
    if (existing !== undefined) return existing;
    const promise = (async (): Promise<ChainScanState | null> => {
      try {
        const client = await this.resolveRpcClient(chainId);
        return { chainId, client, candidates: null, code: new Map() };
      } catch (error) {
        this.recordChainError(state, chainId, errorMessage(error, 'unknown error'));
        return null;
      }
    })();
    state.chains.set(chainId, promise);
    return promise;
  }

  private recordChainError(state: ScanState, chainId: number, message: string): void {
    if (state.chainErrors.some(entry => entry.chainId === chainId)) return;
    state.chainErrors.push({ chainId, message });
    logger.warn({ chainId, reason: message }, 'artifact scan chain failed');
  }

  private async findDeployment(
    state: ScanState,
    runtimeBytecode: string,
    hintName: string,
  ): Promise<ChainMatch | null> {
    const chainIds = await this.candidateChainIds(state);
    let metadataOnly: ChainMatch | null = null;
    for (const chainId of chainIds) {
      const chain = await this.chainFor(state, chainId);
      if (chain === null) continue;
      const candidates = await this.candidatesFor(state, chain);
      const ordered = [...candidates].sort(
        (a, b) => Number(b.names.has(hintName)) - Number(a.names.has(hintName)),
      );
      for (const candidate of ordered) {
        const code = await this.codeOf(state, chain, candidate.address);
        if (code === null || code === '' || code === '0x' || code.length <= 2) continue;
        const comparison = compareRuntimeBytecode(code, runtimeBytecode);
        if (comparison.tier === 'exact') {
          return { chainId, address: candidate.address, tier: 'exact' };
        }
        if (comparison.tier === 'matches-metadata-only' && metadataOnly === null) {
          metadataOnly = { chainId, address: candidate.address, tier: 'matches-metadata-only' };
        }
      }
    }
    return metadataOnly;
  }

  private async codeOf(
    state: ScanState,
    chain: ChainScanState,
    address: Address,
  ): Promise<string | null> {
    const key = address.toLowerCase();
    const existing = chain.code.get(key);
    if (existing !== undefined) return existing;
    const promise = chain.client.getCode({ address }).then(
      code => code,
      error => {
        this.recordChainError(state, chain.chainId, errorMessage(error, 'unknown error'));
        return null;
      },
    );
    chain.code.set(key, promise);
    return promise;
  }

  private async candidatesFor(
    state: ScanState,
    chain: ChainScanState,
  ): Promise<CandidateAddress[]> {
    chain.candidates ??= this.collectCandidateAddresses(state, chain).catch(error => {
      this.recordChainError(state, chain.chainId, errorMessage(error, 'unknown error'));
      return [] as CandidateAddress[];
    });
    return chain.candidates;
  }

  private async collectCandidateAddresses(
    state: ScanState,
    chain: ChainScanState,
  ): Promise<CandidateAddress[]> {
    const byAddress = new Map<string, CandidateAddress>();
    const add = (address: Address, name: string | undefined): void => {
      const key = address.toLowerCase();
      const existing = byAddress.get(key);
      if (existing !== undefined) {
        if (name !== undefined) existing.names.add(name);
        return;
      }
      if (byAddress.size >= MAX_CANDIDATES_PER_CHAIN) return;
      byAddress.set(key, { address, names: new Set(name !== undefined ? [name] : []) });
    };
    for (const root of [...state.projectRoots].sort()) {
      const deployments = await this.broadcastsFor(state, root);
      for (const deployment of deployments) {
        if (deployment.chain === chain.chainId) add(deployment.address, deployment.contractName);
      }
    }
    if (byAddress.size < MAX_CANDIDATES_PER_CHAIN) {
      await this.addCreationCandidates(chain, add);
    }
    return [...byAddress.values()];
  }

  private broadcastsFor(state: ScanState, root: string): Promise<BroadcastDeployment[]> {
    const existing = state.broadcasts.get(root);
    if (existing !== undefined) return existing;
    const promise = this.loadBroadcasts(state, root);
    state.broadcasts.set(root, promise);
    return promise;
  }

  private async loadBroadcasts(state: ScanState, root: string): Promise<BroadcastDeployment[]> {
    const dir = path.join(root, 'broadcast');
    let files: WalkedJsonFile[];
    try {
      files = await walkJsonFiles(dir);
    } catch (error) {
      if (!isEnoentError(error)) {
        state.scanErrors.push(
          `could not read broadcast files under ${dir}: ${errorMessage(error)}`,
        );
        logger.warn({ err: error, dir }, 'broadcast walk failed');
      }
      return [];
    }
    const deployments: BroadcastDeployment[] = [];
    for (const file of files) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readFile(file.absolutePath, 'utf8'));
      } catch {
        continue;
      }
      if (!isRecord(parsed)) continue;
      const chain = toChainId(parsed.chain);
      if (chain === null || !Array.isArray(parsed.transactions)) continue;
      for (const tx of parsed.transactions) {
        if (!isRecord(tx)) continue;
        const rawAddress = tx.contractAddress;
        if (typeof rawAddress !== 'string' || !isAddressShape(rawAddress)) continue;
        const contractName = typeof tx.contractName === 'string' ? tx.contractName : undefined;
        deployments.push({ chain, address: checksumAddress(rawAddress), contractName });
      }
    }
    return deployments;
  }

  private async addCreationCandidates(
    chain: ChainScanState,
    add: (address: Address, name: string | undefined) => void,
  ): Promise<void> {
    const latest = await chain.client.getBlockNumber();
    if (latest > BigInt(MAX_CREATION_SCAN_BLOCK)) return;
    const windowFloor = latest - BigInt(CREATION_SCAN_WINDOW);
    const from = windowFloor > 0n ? windowFloor : 0n;
    for (let blockNumber = latest; blockNumber >= from; blockNumber -= 1n) {
      if (blockNumber < 0n) break;
      const block = await chain.client.getBlock({ blockNumber, includeTransactions: true });
      if (block === null) continue;
      for (const tx of block.transactions) {
        if (tx.to !== null) continue;
        const receipt = await chain.client.getTransactionReceipt({ hash: tx.hash });
        const created = receipt?.contractAddress ?? null;
        if (created === null || !isAddressShape(created)) continue;
        add(checksumAddress(created), undefined);
      }
    }
  }
}

const inferKindFromPath = (relativePath: string): ArtifactScanItem['kind'] =>
  relativePath.endsWith('.dbg.json') || relativePath.includes('/build-info/')
    ? 'hardhat-build-info'
    : 'foundry-artifact';

export const artifactVerifyService = new ArtifactVerifyService();
