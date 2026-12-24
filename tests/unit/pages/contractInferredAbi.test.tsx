import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import './helpers/token/contractInteractionMock';
import { renderInteractAt, expandFunction } from './helpers/token/interactHarness';
import { encodeGuessedCalldata, readRawContract, simulateRawContract } from '@/util/guessedCalls';
import { readAllZeroArgGetters } from '@/util/readAllGetters';
import { getContractCode } from '@/util/realTimeData';
import type { ContractSource } from '@/views/Contract/types';

const { inferredFunctions, signatureOutcomes } = vi.hoisted(() => ({
  inferredFunctions: [
    { selector: '0x06661abd', inputTypes: [], stateMutability: 'view' },
    { selector: '0xd14e62b8', inputTypes: ['uint256'], stateMutability: 'nonpayable' },
    { selector: '0x8456cb59', inputTypes: [], stateMutability: 'nonpayable' },
    { selector: '0x3f4ba83a', inputTypes: [], stateMutability: 'nonpayable' },
    { selector: '0xdeadbeef', inputTypes: [], stateMutability: 'view' },
  ],
  signatureOutcomes: {
    '0x06661abd': { kind: 'function', signatures: ['count()'], source: 'openchain' },
    '0xd14e62b8': { kind: 'function', signatures: ['setCount(uint256)'], source: 'openchain' },
    '0x8456cb59': { kind: 'function', signatures: ['pause()'], source: 'openchain' },
    '0x3f4ba83a': { kind: 'function', signatures: ['unpause()'], source: 'openchain' },
  },
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(async () => {
    throw new Error('RPC disabled in this test');
  }),
  getContractCode: vi.fn(async () => '0x6001600052'),
}));

vi.mock('@/util/inferredAbi', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/inferredAbi')>();
  return {
    ...actual,
    inferAbiFromBytecode: vi.fn(async () => inferredFunctions),
  };
});

vi.mock('@/services/signatures', () => ({
  useSignaturesBatched: () => signatureOutcomes,
}));

vi.mock('@/util/guessedCalls', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/guessedCalls')>();
  return {
    ...actual,
    readRawContract: vi.fn(),
    simulateRawContract: vi.fn(),
  };
});

vi.mock('@/util/readAllGetters', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/readAllGetters')>();
  return {
    ...actual,
    readAllZeroArgGetters: vi.fn(),
  };
});

const PROXY_ADDRESS = '0xabc0000000000000000000000000000000000001';

const unverified: ContractSource = {
  chainId: 1,
  address: PROXY_ADDRESS,
  name: 'Unverified',
  sourceCode: '',
  abi: '[]',
  verificationStatus: 'unverified',
  verificationSource: 'unknown',
  lastChecked: '2026-01-01T00:00:00Z',
};

const renderUnverified = () => renderInteractAt(PROXY_ADDRESS, unverified);

beforeEach(() => {
  vi.mocked(getContractCode).mockReset();
  vi.mocked(getContractCode).mockResolvedValue('0x6001600052');
  vi.mocked(readRawContract).mockReset();
  vi.mocked(simulateRawContract).mockReset();
  vi.mocked(readAllZeroArgGetters).mockReset();
});

describe('ContractInteract inferred ABI (unverified contract)', () => {
  it('shows the guessed ABI banner, chips, resolved names, unresolved selector and risk scan', async () => {
    renderUnverified();

    const banner = await screen.findByTestId('guessed-abi-banner');
    expect(banner).toHaveTextContent('ABI guessed from bytecode');
    expect(banner).toHaveTextContent('Names resolved for 4 of 5 selectors');
    expect(screen.getByTestId('guessed-abi-risk-pausable')).toHaveTextContent('Pausable');
    expect(screen.getByTestId('guessed-write-risk-note')).toBeInTheDocument();

    expect(screen.getAllByTestId('guessed-chip')).toHaveLength(5);
    expect(screen.getByText('count')).toBeInTheDocument();
    expect(screen.getByText('setCount')).toBeInTheDocument();
    expect(screen.getByText('pause')).toBeInTheDocument();
    expect(screen.getByText('unpause')).toBeInTheDocument();
    expect(screen.getAllByText('0xdeadbeef').length).toBeGreaterThan(0);
  });

  it('reads a guessed getter with raw calldata and shows raw hex', async () => {
    const raw = `0x${'0'.repeat(62)}2a`;
    vi.mocked(readRawContract).mockResolvedValue({ success: true, result: raw });
    renderUnverified();
    await screen.findByTestId('guessed-abi-banner');

    expandFunction(/^count/);
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    await waitFor(() => expect(readRawContract).toHaveBeenCalledTimes(1));
    expect(vi.mocked(readRawContract).mock.calls[0][0]).toMatchObject({
      chainId: 1,
      contractAddress: PROXY_ADDRESS,
      data: '0x06661abd',
      blockNumber: undefined,
    });
    expect(await screen.findByTestId('guessed-raw-result-note')).toBeInTheDocument();
    expect(screen.getByText(raw)).toBeInTheDocument();
  });

  it('simulates a guessed write with raw calldata and shows the write warning', async () => {
    vi.mocked(simulateRawContract).mockResolvedValue({
      success: true,
      result: '0x',
      gasUsed: 21000n,
    });
    renderUnverified();
    await screen.findByTestId('guessed-abi-banner');

    expandFunction(/setCount/);
    expect(screen.getAllByTestId('guessed-write-warning').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('arg0 (uint256)'), { target: { value: '42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simulate' }));

    await waitFor(() => expect(simulateRawContract).toHaveBeenCalledTimes(1));
    const expected = encodeGuessedCalldata(
      '0xd14e62b8',
      [{ name: 'arg0', type: 'uint256' }],
      ['42'],
    );
    expect(expected.ok).toBe(true);
    if (expected.ok) {
      expect(vi.mocked(simulateRawContract).mock.calls[0][0]).toMatchObject({
        chainId: 1,
        contractAddress: PROXY_ADDRESS,
        data: expected.data,
      });
    }
    expect(await screen.findByTestId('guessed-raw-result-note')).toBeInTheDocument();
  });

  it('reads all zero-arg guessed getters in one batch and fills the function cards', async () => {
    vi.mocked(readAllZeroArgGetters).mockImplementation(async ({ functions }) => ({
      mode: 'multicall',
      requestCount: 1,
      items: functions.map((func, index) => ({
        func,
        outcome:
          index === 0
            ? { status: 'success', value: '0x2a' }
            : { status: 'failure', reason: 'reverted (no reason)' },
      })),
    }));
    renderUnverified();
    await screen.findByTestId('guessed-abi-banner');

    const button = screen.getByTestId('read-all-getters-button');
    expect(button).toHaveTextContent('Read all getters (2)');
    fireEvent.click(button);

    await screen.findByTestId('read-all-getters-results');
    expect(screen.getByTestId('read-all-getters-meta')).toHaveTextContent(
      'Read in 1 Multicall3 request (aggregate3)',
    );
    const rows = screen.getAllByTestId('read-all-getters-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('data-status', 'success');
    expect(rows[0]).toHaveTextContent('0x2a');
    expect(rows[1]).toHaveAttribute('data-status', 'failure');
    expect(rows[1]).toHaveTextContent('reverted (no reason)');

    expandFunction(/^count/);
    expect(screen.getAllByText('0x2a').length).toBeGreaterThanOrEqual(1);
  });

  it('falls back to Contract ABI not available when bytecode cannot be fetched', async () => {
    vi.mocked(getContractCode).mockResolvedValueOnce(undefined);
    renderUnverified();

    expect(await screen.findByText('Contract ABI not available')).toBeInTheDocument();
    expect(await screen.findByTestId('abi-inference-error')).toHaveTextContent(
      'no bytecode found at this address',
    );
  });
});
