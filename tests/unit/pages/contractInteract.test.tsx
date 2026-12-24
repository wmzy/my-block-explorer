import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import './helpers/token/contractInteractionMock';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
  getContractCode: vi.fn(async () => '0x'),
}));
import {
  READ_ABI,
  TRANSFER_ABI as IMPL_ABI,
  WRITE_ABI,
  verifiedSource,
} from './helpers/token/interactFixtures';
import {
  expandFunction,
  renderInteractAt,
  type InteractProps,
} from './helpers/token/interactHarness';
import { encodeErrorResult, getAddress, parseAbi } from 'viem';

import { readContract, simulateContract } from '@/util/contractInteraction';
import type { ContractSource } from '@/views/Contract/types';

const PROXY_ADDRESS = '0xabc0000000000000000000000000000000000001';
const IMPL_ADDRESS = '0xabc0000000000000000000000000000000000002';

const PROXY_ABI = JSON.stringify([
  {
    type: 'function',
    name: 'admin',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
]);

const OVERLOAD_READ_ABI = JSON.stringify([
  {
    type: 'function',
    name: 'get',
    inputs: [{ name: 'slot', type: 'uint256' }],
    outputs: [{ name: '', type: 'string' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'get',
    inputs: [{ name: 's', type: 'string' }],
    outputs: [{ name: '', type: 'string' }],
    stateMutability: 'view',
  },
]);

const proxyContractSource: ContractSource = {
  chainId: 1,
  address: PROXY_ADDRESS,
  name: 'TokenProxy',
  sourceCode: '',
  abi: PROXY_ABI,
  verificationStatus: 'partial',
  verificationSource: 'sourcify',
  lastChecked: '2026-01-01T00:00:00Z',
  isProxy: true,
  proxyType: 'transparent',
  implementationAddress: IMPL_ADDRESS,
  implementationContract: {
    chainId: 1,
    address: IMPL_ADDRESS,
    name: 'Token',
    sourceCode: '',
    abi: IMPL_ABI,
    verificationStatus: 'verified',
    verificationSource: 'sourcify',
    lastChecked: '2026-01-01T00:00:00Z',
  },
};

const unverified: ContractSource = {
  chainId: 1,
  address: PROXY_ADDRESS,
  sourceCode: '',
  abi: '',
  verificationStatus: 'unverified',
  verificationSource: 'unknown',
  lastChecked: '2026-01-01T00:00:00Z',
};

const simpleSource = (abi: string): ContractSource => verifiedSource(abi, PROXY_ADDRESS, 'Simple');

const renderInteract = (props: InteractProps = {}) =>
  renderInteractAt(PROXY_ADDRESS, proxyContractSource, props);

beforeEach(() => {
  vi.mocked(readContract).mockReset();
  vi.mocked(simulateContract).mockReset();
  vi.mocked(global.fetch).mockClear();
});

describe('ContractInteract proxy target', () => {
  it('lists the proxy ABI\'s admin functions for target \'proxy\'', async () => {
    renderInteract({ contractTarget: 'proxy' });

    expect(await screen.findByText('admin')).toBeInTheDocument();
    expect(screen.queryByText('transfer')).not.toBeInTheDocument();
    expect(
      screen.getByText('Interacting with the proxy contract itself (admin functions).'),
    ).toBeInTheDocument();
  });

  it('lists the implementation ABI\'s functions for target \'impl\'', async () => {
    renderInteract({ contractTarget: 'impl' });

    expect(await screen.findByText('transfer')).toBeInTheDocument();
    expect(screen.queryByText('admin')).not.toBeInTheDocument();
    expect(
      screen.getByText('Interacting with implementation contract via proxy address.'),
    ).toBeInTheDocument();
  });

  it('keeps the unified \'all\' list when no target is passed', async () => {
    renderInteract();

    expect(await screen.findByText('transfer')).toBeInTheDocument();
    expect(screen.getByText('admin')).toBeInTheDocument();
    expect(
      screen.getByText('Interacting with implementation contract via proxy address.'),
    ).toBeInTheDocument();
  });
});

describe('ContractInteract abiOverride', () => {
  it('renders functions from the override ABI on a contract with no server ABI', async () => {
    renderInteractAt(PROXY_ADDRESS, unverified, {
      abiOverride: JSON.stringify([
        {
          type: 'function',
          name: 'owner',
          inputs: [],
          outputs: [{ name: '', type: 'address' }],
          stateMutability: 'view',
        },
      ]),
    });

    expect(await screen.findByText('owner')).toBeInTheDocument();
    expect(screen.queryByText('Contract ABI not available')).not.toBeInTheDocument();
  });

  it('still shows the fallback without any ABI at all', async () => {
    renderInteractAt(PROXY_ADDRESS, unverified);

    expect(await screen.findByText('Contract ABI not available')).toBeInTheDocument();
    expect(await screen.findByTestId('abi-inference-error')).toHaveTextContent(
      'no bytecode found at this address',
    );
  });

  it('queries reads with contractSource null — the override alone is the ABI', async () => {
    vi.mocked(readContract).mockResolvedValue({ success: true, result: '0x1' });

    renderInteractAt(PROXY_ADDRESS, null, { abiOverride: READ_ABI });

    expect(await screen.findByText('owner')).toBeInTheDocument();
    expect(screen.queryByText('Contract source not available')).not.toBeInTheDocument();
    expect(screen.queryByText('Contract ABI not available')).not.toBeInTheDocument();

    expandFunction(/owner/);
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    await waitFor(() => expect(readContract).toHaveBeenCalledTimes(1));
    expect(vi.mocked(readContract).mock.calls[0][0]).toMatchObject({
      abi: READ_ABI,
      blockNumber: undefined,
    });
    expect(await screen.findByText('Result:')).toBeInTheDocument();
  });

  it('simulates writes with contractSource null and tags the result as simulated', async () => {
    vi.mocked(simulateContract).mockResolvedValue({
      success: true,
      result: true,
      gasUsed: 50_000n,
    });

    renderInteractAt(PROXY_ADDRESS, null, { abiOverride: WRITE_ABI });

    expect(await screen.findByText('pause')).toBeInTheDocument();

    expandFunction(/pause/);
    fireEvent.click(screen.getByRole('button', { name: 'Simulate' }));

    await waitFor(() => expect(simulateContract).toHaveBeenCalledTimes(1));
    expect(vi.mocked(simulateContract).mock.calls[0][0]).toMatchObject({
      abi: WRITE_ABI,
    });
    expect(await screen.findByText('simulated — not sent')).toBeInTheDocument();
  });
});

describe('ContractInteract block override validation', () => {
  it('flags a non-numeric override inline and makes no network call', async () => {
    renderInteract({ contractSource: simpleSource(READ_ABI) });
    expect(await screen.findByText('owner')).toBeInTheDocument();

    const blockInput = screen.getByLabelText('Block number override');
    fireEvent.change(blockInput, { target: { value: '12ab' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a block number');

    expandFunction(/owner/);
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(readContract).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(screen.queryByText('Network error')).not.toBeInTheDocument();
  });

  it('rejects named tags — the call path only understands decimal heights', async () => {
    renderInteract({ contractSource: simpleSource(READ_ABI) });
    expect(await screen.findByText('owner')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Block number override'), {
      target: { value: 'latest' },
    });
    expandFunction(/owner/);
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a block number');
    expect(readContract).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('routes a digits-only override as a bigint blockNumber', async () => {
    vi.mocked(readContract).mockResolvedValue({ success: true, result: '0x1' });

    renderInteract({ contractSource: simpleSource(READ_ABI) });
    expect(await screen.findByText('owner')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Block number override'), {
      target: { value: ' 19000000 ' },
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    expandFunction(/owner/);
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    await waitFor(() => expect(readContract).toHaveBeenCalledTimes(1));
    expect(vi.mocked(readContract).mock.calls[0][0]).toMatchObject({
      blockNumber: 19_000_000n,
      abi: READ_ABI,
    });
    expect(await screen.findByText('Result:')).toBeInTheDocument();
  });

  it('clears the inline error when the override is reset', async () => {
    renderInteract({ contractSource: simpleSource(READ_ABI) });
    expect(await screen.findByText('owner')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Block number override'), {
      target: { value: '0x12' },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a block number');

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Block number override')).toHaveValue('');
  });
});

describe('ContractInteract write simulation framing', () => {
  it('tags every write result card as simulated — not sent', async () => {
    vi.mocked(simulateContract).mockResolvedValue({
      success: true,
      result: true,
      gasUsed: 50_000n,
    });

    renderInteract({ contractSource: simpleSource(WRITE_ABI) });
    expect(await screen.findByText('pause')).toBeInTheDocument();

    expandFunction(/pause/);
    fireEvent.click(screen.getByRole('button', { name: 'Simulate' }));

    expect(await screen.findByText('simulated — not sent')).toBeInTheDocument();
    expect(screen.getByText(/Write functions are simulations only\./)).toBeInTheDocument();
  });

  it('keeps read result cards untagged', async () => {
    vi.mocked(readContract).mockResolvedValue({ success: true, result: '0x1' });

    renderInteract({ contractSource: simpleSource(READ_ABI) });
    expect(await screen.findByText('owner')).toBeInTheDocument();

    expandFunction(/owner/);
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(await screen.findByText('Result:')).toBeInTheDocument();
    expect(screen.queryByText('simulated — not sent')).not.toBeInTheDocument();
  });
});

describe('ContractInteract same-name overloads', () => {
  it('keeps each overload\'s result in its own slot', async () => {
    vi.mocked(readContract)
      .mockResolvedValueOnce({ success: true, result: 'uint-result' })
      .mockResolvedValueOnce({ success: true, result: 'string-result' });

    renderInteract({ contractSource: simpleSource(OVERLOAD_READ_ABI) });
    expect((await screen.findAllByText('get')).length).toBe(2);

    const headers = screen.getAllByRole('button', { name: /get/ });
    expect(headers).toHaveLength(2);

    fireEvent.click(headers[0]);
    fireEvent.change(screen.getByLabelText('slot (uint256)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));
    expect(await screen.findByText('uint-result')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /get/ })[1]);
    fireEvent.change(screen.getByLabelText('s (string)'), { target: { value: '5' } });
    const queryButtons = screen.getAllByRole('button', { name: 'Query' });
    expect(queryButtons).toHaveLength(2);
    fireEvent.click(queryButtons[1]);

    expect(await screen.findByText('string-result')).toBeInTheDocument();
    expect(screen.getByText('uint-result')).toBeInTheDocument();
    expect(screen.getAllByText('Result:')).toHaveLength(2);
  });
});

describe('ContractInteract revert decoding', () => {
  const readErrorAbi = parseAbi([
    'function owner() view returns (address)',
    'error Blacklisted(address account)',
  ]);
  const READ_ERROR_ABI = JSON.stringify(readErrorAbi);
  const blacklistData = encodeErrorResult({
    abi: readErrorAbi,
    errorName: 'Blacklisted',
    args: [PROXY_ADDRESS],
  });

  it('decodes a custom-error revert of a failed query inline', async () => {
    vi.mocked(readContract).mockRejectedValue(
      new Error('The contract function "owner" reverted.', {
        cause: Object.assign(new Error('RPC error'), { data: blacklistData }),
      }),
    );

    renderInteract({ contractSource: simpleSource(READ_ERROR_ABI) });
    expect(await screen.findByText('owner')).toBeInTheDocument();

    expandFunction(/owner/);
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(
      await screen.findByText(
        `ContractFunctionReverted: Blacklisted(${getAddress(PROXY_ADDRESS)})`,
      ),
    ).toBeInTheDocument();
  });

  it('keeps the verbatim message when the revert payload matches no ABI error', async () => {
    const undecodable = `0xdeadbeef${'0'.repeat(120)}`;
    vi.mocked(readContract).mockRejectedValue(
      new Error('The contract function "owner" reverted.', {
        cause: Object.assign(new Error('RPC error'), { data: undecodable }),
      }),
    );

    renderInteract({ contractSource: simpleSource(READ_ERROR_ABI) });
    expect(await screen.findByText('owner')).toBeInTheDocument();

    expandFunction(/owner/);
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(await screen.findByText('The contract function "owner" reverted.')).toBeInTheDocument();
    expect(screen.queryByText(/ContractFunctionReverted/)).not.toBeInTheDocument();
  });
});
