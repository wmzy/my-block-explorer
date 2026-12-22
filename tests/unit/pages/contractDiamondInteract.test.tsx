import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import './helpers/token/contractInteractionMock';
import { expandFunction, renderInteractAt } from './helpers/token/interactHarness';

import { mergeFacetAbis } from '@/views/Contract/ContractInteract';
import { readContract } from '@/util/contractInteraction';
import type { ContractSource } from '@/views/Contract/types';

vi.mock('@/services/contracts', () => ({
  fetchContractAbi: vi.fn(),
}));

import { fetchContractAbi } from '@/services/contracts';

const DIAMOND = '0xd1a000000000000000000000000000000000001';
const FACET_0 = '0xfac0000000000000000000000000000000000001';
const FACET_1 = '0xfac1111111111111111111111111111111111111';

const functionEntry = (
  name: string,
  inputs: Array<{ name: string; type: string }> = [],
): Record<string, unknown> => ({
  type: 'function',
  name,
  inputs,
  outputs: [],
  stateMutability: inputs.length > 0 ? 'nonpayable' : 'view',
});

const FACET_0_ABI = JSON.stringify([
  functionEntry('transfer', [
    { name: 'to', type: 'address' },
    { name: 'amount', type: 'uint256' },
  ]),
  functionEntry('shared'),
  { type: 'event', name: 'Transfer', inputs: [] },
]);

const FACET_1_ABI = JSON.stringify([
  { ...functionEntry('mint', [{ name: 'tokens', type: 'uint256' }]), stateMutability: 'view' },
  functionEntry('shared'),
  { type: 'event', name: 'Transfer', inputs: [] },
]);

const PROXY_ABI = JSON.stringify([functionEntry('facets')]);

const diamondSource: ContractSource = {
  chainId: 1,
  address: DIAMOND,
  name: 'Diamond',
  sourceCode: '',
  abi: PROXY_ABI,
  verificationStatus: 'verified',
  verificationSource: 'sourcify',
  lastChecked: '2026-01-01T00:00:00Z',
  isProxy: true,
  proxyType: 'diamond',
  implementationAddress: FACET_0,
  implementationAddresses: [FACET_0, FACET_1],
  implementationContract: {
    chainId: 1,
    address: FACET_0,
    name: 'Facet0',
    sourceCode: '',
    abi: FACET_0_ABI,
    verificationStatus: 'verified',
    verificationSource: 'sourcify',
    lastChecked: '2026-01-01T00:00:00Z',
  },
};

const mockFacetAbi = (abi: string | null) =>
  vi.mocked(fetchContractAbi).mockResolvedValue(abi === null ? undefined : { abi });

beforeEach(() => {
  vi.mocked(readContract).mockReset();
  vi.mocked(fetchContractAbi).mockReset();
  vi.mocked(global.fetch).mockClear();
});

describe('mergeFacetAbis pure merge', () => {
  it('appends unique facet functions after facet[0] and keeps the first definition of shared signatures', () => {
    const merge = mergeFacetAbis(FACET_0_ABI, [{ address: FACET_1, abi: FACET_1_ABI }]);

    expect(merge.unavailable).toEqual([]);
    expect(merge.skippedSignatures).toEqual(['shared()']);
    const entries = JSON.parse(merge.merged ?? '[]') as Array<{ name?: string }>;
    const names = entries.map(entry => entry.name);
    expect(names.filter(name => name === 'shared')).toHaveLength(1);
    expect(names).toContain('transfer');
    expect(names).toContain('mint');
    expect(entries.filter(entry => entry.name === 'Transfer')).toHaveLength(1);
  });

  it('keeps facet[0] as the winner even when extras carry the conflict', () => {
    const conflicting = JSON.stringify([
      functionEntry('transfer', [
        { name: 'to', type: 'address' },
        { name: 'amount', type: 'uint256' },
      ]),
    ]);
    const merge = mergeFacetAbis(FACET_0_ABI, [{ address: FACET_1, abi: conflicting }]);

    expect(merge.skippedSignatures).toEqual(['transfer(address,uint256)']);
    const entries = JSON.parse(merge.merged ?? '[]') as Array<{ name?: string; type?: string }>;
    expect(
      entries.filter(entry => entry.type === 'function' && entry.name === 'transfer'),
    ).toHaveLength(1);
  });

  it('marks facets whose ABI never arrived as unavailable', () => {
    const merge = mergeFacetAbis(FACET_0_ABI, [
      { address: FACET_1, abi: null },
      { address: DIAMOND, abi: 'not json' },
    ]);

    expect(merge.unavailable).toEqual([FACET_1, DIAMOND]);
    expect(merge.skippedSignatures).toEqual([]);
  });

  it('answers undefined only when nothing contributed', () => {
    expect(mergeFacetAbis(undefined, []).merged).toBeUndefined();
    expect(mergeFacetAbis('[]', []).merged).toBe('[]');
    expect(mergeFacetAbis(undefined, [{ address: FACET_1, abi: FACET_1_ABI }]).merged).toBe(
      FACET_1_ABI,
    );
  });
});

describe('ContractInteract diamond facet merge', () => {
  it('lists functions from every facet and routes calls through the merged ABI', async () => {
    mockFacetAbi(FACET_1_ABI);
    vi.mocked(readContract).mockResolvedValue({ success: true, result: true });

    renderInteractAt(DIAMOND, diamondSource, { contractTarget: 'impl' });

    expect(await screen.findByText('transfer')).toBeInTheDocument();
    expect(await screen.findByText('mint')).toBeInTheDocument();
    expect(screen.getAllByText('shared')).toHaveLength(1);
    expect(screen.getByText(/the function list merges every facet\u2019s ABI/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Shared function signatures kept from the first facet: shared().',
    );

    expandFunction(/mint/);
    fireEvent.change(screen.getByLabelText('tokens (uint256)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    await waitFor(() => expect(readContract).toHaveBeenCalledTimes(1));
    const abiArg = vi.mocked(readContract).mock.calls[0][0].abi as string;
    const names = (JSON.parse(abiArg) as Array<{ name?: string }>).map(entry => entry.name);
    expect(names).toContain('mint');
    expect(names).toContain('transfer');
  });

  it('names facets whose ABI is unavailable instead of silently narrowing the surface', async () => {
    mockFacetAbi(null);
    vi.mocked(fetchContractAbi).mockRejectedValue(new Error('boom'));

    renderInteractAt(DIAMOND, diamondSource, { contractTarget: 'impl' });

    expect(await screen.findByText('transfer')).toBeInTheDocument();
    expect(screen.queryByText('mint')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(`ABI unavailable for ${FACET_1}`);
  });

  it('keeps the plain implementation banner for ordinary proxies', async () => {
    const ordinary = {
      ...diamondSource,
      proxyType: 'transparent' as const,
      implementationAddresses: [FACET_0],
    };

    renderInteractAt(DIAMOND, ordinary, { contractTarget: 'impl' });

    expect(
      await screen.findByText('Interacting with implementation contract via proxy address.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
