import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';

import { ContractInteract } from '@/views/Contract/ContractInteract';
import { AbiListPanel } from '@/views/Contract/AbiListPanel';
import { createRpcClient } from '@/util/realTimeData';

vi.mock('@/util/realTimeData', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/realTimeData')>();
  return { ...actual, createRpcClient: vi.fn() };
});

const NullView = () => null;
const routes = createRoutes([
  { path: '/chain/:chainId/tx/:txHash', component: () => NullView },
  { path: '/chain/:chainId/contract/:address', component: () => NullView },
]);

const ABI = JSON.stringify([
  {
    type: 'function',
    name: 'name',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
    stateMutability: 'view',
  },
]);

const ADDRESS_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const ADDRESS_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

const wrap = (node: React.ReactNode) =>
  render(
    <MemoryRouter routes={routes} initialEntries={[`/chain/1/contract/${ADDRESS_A}`]}>
      {node}
    </MemoryRouter>,
  );

describe('ContractInteract resets per-contract state on an address change', () => {
  beforeEach(() => {
    vi.mocked(createRpcClient).mockReset();
    vi.mocked(createRpcClient).mockResolvedValue({
      readContract: vi.fn().mockResolvedValue('Wrapped Ether'),
      simulateContract: vi.fn().mockResolvedValue({ result: 1n, request: {} }),
    } as unknown as Awaited<ReturnType<typeof createRpcClient>>);
  });

  it('does not render the previous contract result under the new contract', async () => {
    const { rerender } = wrap(
      <ContractInteract
        chainId={1}
        contractAddress={ADDRESS_A}
        contractSource={null}
        abiOverride={ABI}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /name/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));
    expect(await screen.findByText('Wrapped Ether')).toBeInTheDocument();

    await act(async () => {
      rerender(
        <MemoryRouter routes={routes} initialEntries={[`/chain/1/contract/${ADDRESS_B}`]}>
          <ContractInteract
            chainId={1}
            contractAddress={ADDRESS_B}
            contractSource={null}
            abiOverride={ABI}
          />
        </MemoryRouter>,
      );
    });

    expect(screen.queryByText('Wrapped Ether')).not.toBeInTheDocument();
  });
});

describe('AbiListPanel resets its filter when the ABI changes', () => {
  const abiWith = (name: string) =>
    JSON.stringify([
      {
        type: 'function',
        name,
        inputs: [],
        outputs: [],
        stateMutability: 'view',
      },
    ]);

  it('clears the name filter so the new contract list is not silently hidden', async () => {
    const { rerender } = wrap(
      <AbiListPanel abi={JSON.parse(abiWith('transfer'))} rawJson={abiWith('transfer')} />,
    );

    const input = screen.getByLabelText('Filter ABI entries by name or type');
    fireEvent.change(input, { target: { value: 'transfer' } });
    expect(input).toHaveValue('transfer');

    await act(async () => {
      rerender(
        <MemoryRouter routes={routes} initialEntries={[`/chain/1/contract/${ADDRESS_B}`]}>
          <AbiListPanel abi={JSON.parse(abiWith('approve'))} rawJson={abiWith('approve')} />
        </MemoryRouter>,
      );
    });

    expect(screen.getByLabelText('Filter ABI entries by name or type')).toHaveValue('');
    expect(screen.getByText(/approve/)).toBeInTheDocument();
  });
});
