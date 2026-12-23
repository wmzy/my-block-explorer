import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const { mockGet, mockPost } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPost: vi.fn(),
}));

// Keeps the real pure helpers (isBackendUnreachable, withSignal, …) from http.ts;
// only the network verbs the compile panel calls are stubbed.
vi.mock('@/util/http', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/http')>();
  return {
    ...actual,
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  };
});

import { CompileVerifyPanel } from '@/views/Contract/CompileVerifyPanel';

const ADDRESS = '0x1111111111111111111111111111111111111111';
const SOLC_24 = '0.8.24+commit.e11b9ed9';
const SOLC_19 = '0.8.19+commit.7dd6d404';

const VERSIONS = [
  { version: '0.8.24', longVersion: SOLC_24, prerelease: false },
  { version: '0.8.19', longVersion: SOLC_19, prerelease: false },
];

const renderPanel = () =>
  render(<CompileVerifyPanel chainId={1} address={ADDRESS} onVerified={vi.fn()} />);

const waitForVersions = () =>
  waitFor(() => expect(screen.getByRole('option', { name: SOLC_24 })).toBeInTheDocument());

const jsonFile = (content: string, name: string): File =>
  new File([content], name, { type: 'application/json' });

const sourceFile = (path: string, content: string): File => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const file = new File([content], name, { type: 'text/plain' });
  Object.defineProperty(file, 'webkitRelativePath', { value: path, configurable: true });
  return file;
};

const pickArtifact = (file: File): void => {
  fireEvent.change(screen.getByTestId('compile-verify-artifact-file'), {
    target: { files: [file] },
  });
};

const pickSources = (files: File[]): void => {
  fireEvent.change(screen.getByTestId('compile-verify-sources-dir'), {
    target: { files },
  });
};

const textarea = (): HTMLTextAreaElement =>
  screen.getByLabelText('Standard JSON input (a Hardhat build-info file works verbatim)');

const parsedInput = (): Record<string, unknown> =>
  JSON.parse(textarea().value) as Record<string, unknown>;

const findJson = (name = 'Counter.json') => jsonFile(JSON.stringify(foundryArtifact()), name);

type FoundryMetadataOverrides = {
  sources?: Record<string, unknown>;
  settings?: Record<string, unknown>;
};

const foundryArtifact = (overrides: FoundryMetadataOverrides = {}) => ({
  abi: [{ type: 'function', name: 'count', inputs: [], outputs: [{ type: 'uint256' }] }],
  deployedBytecode: { object: '0x6080', sourceMap: '', linkReferences: {} },
  metadata: {
    compiler: { version: SOLC_24 },
    language: 'Solidity',
    settings: {
      compilationTarget: { 'src/Counter.sol': 'Counter' },
      optimizer: { enabled: true, runs: 200 },
      evmVersion: 'paris',
      remappings: [],
      metadata: { bytecodeHash: 'ipfs' },
      viaIR: true,
      ...overrides.settings,
    },
    sources: overrides.sources ?? { 'src/Counter.sol': { keccak256: '0x00', urls: [] } },
  },
});

const HARDHAT_BUILD_INFO = {
  _format: 'hh-sol-build-info-1',
  solcVersion: '0.8.24',
  solcLongVersion: SOLC_24,
  input: {
    language: 'Solidity',
    sources: { 'contracts/HardhatCounter.sol': { content: 'contract HardhatCounter {}' } },
    settings: { optimizer: { enabled: true, runs: 200 }, outputSelection: {} },
  },
  output: {},
};

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockGet.mockResolvedValue({ versions: VERSIONS });
  mockPost.mockResolvedValue({
    verified: true,
    tier: 'exact',
    contractName: 'Counter',
    compilerVersion: SOLC_24,
  });
});

describe('CompileVerifyPanel — Foundry artifact + project directory flow', () => {
  it('assembles Standard JSON, preselects the compiler, fills the contract name and submits', async () => {
    renderPanel();
    await waitForVersions();

    pickArtifact(findJson());
    await screen.findByText(
      /Foundry artifact loaded \(src\/Counter\.sol:Counter, solc 0\.8\.24\+commit\.e11b9ed9\)/,
    );
    expect(textarea()).toHaveValue('');

    pickSources([sourceFile('counter/src/Counter.sol', 'contract Counter {}')]);

    const note = await screen.findByText(
      'Foundry artifact resolved — 1/1 source files matched; Standard JSON filled above.',
    );
    expect(note).toBeInTheDocument();
    expect(screen.getByLabelText('Compiler version')).toHaveValue(SOLC_24);
    expect(screen.getByLabelText(/Contract name/)).toHaveValue('src/Counter.sol:Counter');

    const standard = parsedInput();
    expect(standard.language).toBe('Solidity');
    expect(standard.sources).toEqual({
      'src/Counter.sol': { content: 'contract Counter {}' },
    });
    expect(standard.settings).toEqual({
      optimizer: { enabled: true, runs: 200 },
      evmVersion: 'paris',
      remappings: [],
      metadata: { bytecodeHash: 'ipfs' },
      viaIR: true,
    });
    expect(standard.settings).not.toHaveProperty('compilationTarget');

    fireEvent.click(screen.getByRole('button', { name: 'Verify by compiling' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    const [url, body] = mockPost.mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe(`/api/chains/1/contracts/${ADDRESS}/verify/compile`);
    expect(body).toEqual({
      compilerVersion: SOLC_24,
      standardJsonInput: standard,
      contractName: 'src/Counter.sol:Counter',
    });
    expect(await screen.findByTestId('compile-verify-result')).toHaveTextContent(/Verified/);
  });

  it('lists the missing metadata sources, does not fill the input and keeps submit disabled', async () => {
    renderPanel();
    await waitForVersions();

    pickArtifact(findJson());
    await screen.findByText(/Foundry artifact loaded/);
    pickSources([sourceFile('counter/README.md', 'not a source')]);

    const note = await screen.findByTestId('compile-verify-artifact-note');
    await waitFor(() => expect(note).toHaveTextContent(/were not found in the picked directory/));
    expect(note).toHaveAttribute('role', 'alert');
    expect(note).toHaveTextContent(/the Standard JSON input was not filled/);
    expect(note).toHaveTextContent('Missing: src/Counter.sol');
    expect(textarea()).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Verify by compiling' })).toBeDisabled();
  });

  it('resolves sources through explicit metadata.settings.remappings (with leading context)', async () => {
    const artifact = foundryArtifact({
      sources: {
        'src/Counter.sol': { urls: [] },
        '@openzeppelin/contracts/token/ERC20/ERC20.sol': { urls: [] },
      },
      settings: {
        remappings: [
          'src/Counter.sol:@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/',
        ],
      },
    });
    renderPanel();
    await waitForVersions();

    pickArtifact(jsonFile(JSON.stringify(artifact), 'Counter.json'));
    await screen.findByText(/Foundry artifact loaded/);
    pickSources([
      sourceFile('pkg/src/Counter.sol', 'contract Counter {}'),
      sourceFile(
        'pkg/lib/openzeppelin-contracts/contracts/token/ERC20/ERC20.sol',
        'contract ERC20 {}',
      ),
    ]);

    await screen.findByText(
      'Foundry artifact resolved — 2/2 source files matched; Standard JSON filled above.',
    );
    expect(parsedInput().sources).toEqual({
      'src/Counter.sol': { content: 'contract Counter {}' },
      '@openzeppelin/contracts/token/ERC20/ERC20.sol': { content: 'contract ERC20 {}' },
    });
  });

  it('guesses lib remappings from picked paths when metadata.settings.remappings is empty', async () => {
    const artifact = foundryArtifact({
      sources: {
        'src/Counter.sol': { urls: [] },
        'fake-lib/Math.sol': { urls: [] },
        'fake-lib/Other.sol': { urls: [] },
      },
    });
    renderPanel();
    await waitForVersions();

    pickArtifact(jsonFile(JSON.stringify(artifact), 'Counter.json'));
    await screen.findByText(/Foundry artifact loaded/);
    pickSources([
      sourceFile('pkg/src/Counter.sol', 'contract Counter {}'),
      sourceFile('pkg/lib/fake-lib/src/Math.sol', 'library Math {}'),
      sourceFile('pkg/lib/fake-lib/Other.sol', 'library Other {}'),
    ]);

    await screen.findByText(
      'Foundry artifact resolved — 3/3 source files matched; Standard JSON filled above.',
    );
    expect(parsedInput().sources).toEqual({
      'src/Counter.sol': { content: 'contract Counter {}' },
      'fake-lib/Math.sol': { content: 'library Math {}' },
      'fake-lib/Other.sol': { content: 'library Other {}' },
    });
  });

  it('resolves an ambiguous suffix to the first picked file', async () => {
    const artifact = foundryArtifact();
    renderPanel();
    await waitForVersions();

    pickArtifact(jsonFile(JSON.stringify(artifact), 'Counter.json'));
    await screen.findByText(/Foundry artifact loaded/);
    pickSources([
      sourceFile('first/src/Counter.sol', 'contract FirstCounter {}'),
      sourceFile('second/src/Counter.sol', 'contract SecondCounter {}'),
    ]);

    await screen.findByText(
      'Foundry artifact resolved — 1/1 source files matched; Standard JSON filled above.',
    );
    expect(parsedInput().sources).toEqual({
      'src/Counter.sol': { content: 'contract FirstCounter {}' },
    });
  });

  it('accepts JSON-string metadata, a v-prefixed short compiler version and context-stripped remappings', async () => {
    const artifact = {
      abi: [],
      deployedBytecode: '0x6080',
      metadata: JSON.stringify({
        compiler: { version: 'v0.8.19' },
        settings: {
          compilationTarget: { 'src/A.sol': 'A' },
          remappings: ['src/Helper.sol:lib/=src/lib/'],
          optimizer: { enabled: true, runs: 1 },
        },
        sources: {
          'src/A.sol': { urls: [] },
          'lib/Helper.sol': { urls: [] },
        },
      }),
    };
    renderPanel();
    await waitForVersions();

    pickArtifact(jsonFile(JSON.stringify(artifact), 'A.json'));
    await screen.findByText(/Foundry artifact loaded \(src\/A\.sol:A, solc v0\.8\.19\)/);
    pickSources([
      sourceFile('pkg/src/A.sol', 'contract A {}'),
      sourceFile('pkg/src/lib/Helper.sol', 'library Helper {}'),
    ]);

    await screen.findByText(
      'Foundry artifact resolved — 2/2 source files matched; Standard JSON filled above.',
    );
    expect(screen.getByLabelText('Compiler version')).toHaveValue(SOLC_19);
    expect(parsedInput().sources).toEqual({
      'src/A.sol': { content: 'contract A {}' },
      'lib/Helper.sol': { content: 'library Helper {}' },
    });
  });

  it('fills the textarea verbatim for a Hardhat build-info file and preselects its compiler', async () => {
    renderPanel();
    await waitForVersions();

    const raw = JSON.stringify(HARDHAT_BUILD_INFO, null, 2);
    pickArtifact(jsonFile(raw, 'build-info.json'));

    await waitFor(() => expect(textarea()).toHaveValue(raw));
    expect(screen.getByLabelText('Compiler version')).toHaveValue(SOLC_24);
    const hint = screen.getByText(/Hardhat build-info detected/);
    expect(hint).toHaveTextContent(/its input/);
    expect(screen.queryByTestId('compile-verify-artifact-note')).not.toBeInTheDocument();
  });

  it('clears an auto-filled contract name on the next pick but keeps one the user typed', async () => {
    renderPanel();
    await waitForVersions();

    pickArtifact(findJson());
    await screen.findByText(/Foundry artifact loaded/);
    pickSources([sourceFile('counter/src/Counter.sol', 'contract Counter {}')]);
    await screen.findByText(
      'Foundry artifact resolved — 1/1 source files matched; Standard JSON filled above.',
    );
    const contractInput = screen.getByLabelText(/Contract name/);
    expect(contractInput).toHaveValue('src/Counter.sol:Counter');

    const raw = JSON.stringify(HARDHAT_BUILD_INFO);
    pickArtifact(jsonFile(raw, 'build-info.json'));
    await waitFor(() => expect(contractInput).toHaveValue(''));
    expect(textarea()).toHaveValue(raw);

    fireEvent.change(contractInput, {
      target: { value: 'contracts/HardhatCounter.sol:HardhatCounter' },
    });
    pickArtifact(jsonFile(raw, 'build-info.json'));
    await waitFor(() => expect(textarea()).toHaveValue(raw));
    expect(contractInput).toHaveValue('contracts/HardhatCounter.sol:HardhatCounter');
  });

  it('explains a picker file that is neither format and clears an auto-filled input', async () => {
    renderPanel();
    await waitForVersions();

    const raw = JSON.stringify(HARDHAT_BUILD_INFO);
    pickArtifact(jsonFile(raw, 'build-info.json'));
    await waitFor(() => expect(textarea()).toHaveValue(raw));

    pickArtifact(jsonFile('{"hello":"world"}', 'other.json'));
    const note = await screen.findByTestId('compile-verify-artifact-note');
    expect(note).toHaveAttribute('role', 'alert');
    expect(note).toHaveTextContent(/neither a Foundry out\/<Contract>\.json artifact/);
    await waitFor(() => expect(textarea()).toHaveValue(''));
    expect(screen.getByRole('button', { name: 'Verify by compiling' })).toBeDisabled();

    pickArtifact(jsonFile('not json at all', 'broken.json'));
    await waitFor(() =>
      expect(screen.getByTestId('compile-verify-artifact-note')).toHaveTextContent(
        /not valid JSON/,
      ),
    );
  });

  it('hints for the project directory when only the Foundry artifact is picked', async () => {
    renderPanel();
    await waitForVersions();

    pickArtifact(findJson());

    const note = await screen.findByTestId('compile-verify-artifact-note');
    expect(note).toHaveTextContent(
      /Foundry artifact loaded \(src\/Counter\.sol:Counter, solc 0\.8\.24\+commit\.e11b9ed9\)/,
    );
    expect(note).toHaveTextContent(/pick the project directory/);
    expect(textarea()).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Verify by compiling' })).toBeDisabled();
  });

  it('keeps the pasted-textarea flow working and submits the parsed input', async () => {
    renderPanel();
    await waitForVersions();

    const raw = JSON.stringify({
      language: 'Solidity',
      sources: { 'src/Counter.sol': { content: 'contract Counter {}' } },
      settings: { optimizer: { enabled: true, runs: 200 } },
    });
    fireEvent.change(
      screen.getByLabelText('Standard JSON input (a Hardhat build-info file works verbatim)'),
      { target: { value: raw } },
    );

    const select = screen.getByLabelText('Compiler version');
    fireEvent.change(select, { target: { value: SOLC_19 } });
    expect(select).toHaveValue(SOLC_19);

    fireEvent.click(screen.getByRole('button', { name: 'Verify by compiling' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    const [url, body] = mockPost.mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe(`/api/chains/1/contracts/${ADDRESS}/verify/compile`);
    expect(body).toEqual({
      compilerVersion: SOLC_19,
      standardJsonInput: JSON.parse(raw) as Record<string, unknown>,
    });
  });
});

describe('CompileVerifyPanel — artifact flow without a picked artifact', () => {
  it('hints to pick the artifact once only the project directory is chosen', async () => {
    renderPanel();
    await waitForVersions();

    pickSources([sourceFile('pkg/src/Counter.sol', 'contract Counter {}')]);

    const note = await screen.findByTestId('compile-verify-artifact-note');
    expect(note).toHaveTextContent(
      /1 source file picked — now pick the Foundry out\/<Contract>\.json artifact/,
    );
    expect(textarea()).toHaveValue('');
  });
});
