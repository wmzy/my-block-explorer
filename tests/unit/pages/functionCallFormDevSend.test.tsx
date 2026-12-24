import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import type { ComponentProps } from 'react';
import { toFunctionSelector } from 'viem';
import '@testing-library/jest-dom/vitest';

import { FunctionCallForm } from '@/views/Contract/FunctionCallForm';
import * as devNode from '@/services/devNode';
import type { EnhancedContractFunction } from '@/util/contractAbi';
import { CONTRACT, TX_HASH } from './helpers/token/interactFixtures';
import { makeWallet } from './helpers/token/walletStub';

vi.mock('@/services/devNode', () => ({
  sendFromNodeAccount: vi.fn(),
}));

const sendFromNodeAccount = vi.mocked(devNode.sendFromNodeAccount);

const ACCOUNT_A = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const ACCOUNT_B = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const DEV_ACCOUNTS = [ACCOUNT_A, ACCOUNT_B];

type FormProps = ComponentProps<typeof FunctionCallForm>;

const NullView = () => null;
const routes = createRoutes([{ path: '/chain/:chainId/tx/:txHash', component: () => NullView }]);

const makeFunc = (
  name: string,
  interactionType: 'read' | 'write',
  stateMutability: EnhancedContractFunction['stateMutability'] = interactionType === 'read'
    ? 'view'
    : 'nonpayable',
  inputs: EnhancedContractFunction['inputs'] = [],
): EnhancedContractFunction => ({
  name,
  type: 'function',
  inputs,
  outputs: [],
  stateMutability,
  interactionType,
  source: 'impl',
});

const onCall = vi.fn();

const renderForm = (func: EnhancedContractFunction, extra: Partial<FormProps> = {}) => {
  render(
    <MemoryRouter routes={routes} initialEntries={[`/chain/1/contract/${CONTRACT}`]}>
      <FunctionCallForm
        func={func}
        onCall={onCall}
        results={{}}
        errors={{}}
        loadingStates={{}}
        chainId={1}
        blockNumber=""
        contractAddress={CONTRACT}
        defaultExpanded
        {...extra}
      />
    </MemoryRouter>,
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  sendFromNodeAccount.mockResolvedValue(TX_HASH);
});

describe('FunctionCallForm dev node send', () => {
  it('sends the encoded call from the selected node account and links the hash', async () => {
    renderForm(makeFunc('pause', 'write'), {
      devNodeKind: 'anvil',
      devAccounts: DEV_ACCOUNTS,
    });

    const select = screen.getByTestId('dev-send-account');
    expect(select).toHaveValue(ACCOUNT_A);
    const options = within(select).getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveAttribute('value', ACCOUNT_A);
    expect(options[1]).toHaveAttribute('value', ACCOUNT_B);
    expect(options[1]).toHaveTextContent('0x709979...dc79C8');
    expect(screen.getByTestId('dev-send-hint')).toHaveTextContent(/signed by the dev node/);

    fireEvent.change(select, { target: { value: ACCOUNT_B } });
    fireEvent.click(screen.getByTestId('dev-send-button'));

    await waitFor(() =>
      expect(sendFromNodeAccount).toHaveBeenCalledWith(1, {
        from: ACCOUNT_B,
        to: CONTRACT,
        data: toFunctionSelector('pause()'),
      }),
    );

    const result = await screen.findByTestId('dev-send-result');
    expect(result).toHaveTextContent(TX_HASH);
    expect(within(result).getByRole('link')).toHaveAttribute('href', `/chain/1/tx/${TX_HASH}`);
  });

  it('passes a payable value parsed to wei', async () => {
    renderForm(makeFunc('deposit', 'write', 'payable'), {
      devNodeKind: 'anvil',
      devAccounts: [ACCOUNT_A],
    });

    fireEvent.change(screen.getByLabelText('Value (ETH)'), { target: { value: '0.5' } });
    fireEvent.click(screen.getByTestId('dev-send-button'));

    await waitFor(() =>
      expect(sendFromNodeAccount).toHaveBeenCalledWith(1, {
        from: ACCOUNT_A,
        to: CONTRACT,
        data: toFunctionSelector('deposit()'),
        valueWei: 500000000000000000n,
      }),
    );
  });

  it('shows the node rejection message verbatim in an alert', async () => {
    sendFromNodeAccount.mockRejectedValueOnce(
      new Error('anvil: sender account is not unlocked (code -32000)'),
    );
    renderForm(makeFunc('pause', 'write'), {
      devNodeKind: 'anvil',
      devAccounts: DEV_ACCOUNTS,
    });

    fireEvent.click(screen.getByTestId('dev-send-button'));

    const alert = await screen.findByTestId('dev-send-error');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('anvil: sender account is not unlocked (code -32000)');
    expect(screen.queryByTestId('dev-send-result')).not.toBeInTheDocument();
  });

  it('disables the node send while the calldata cannot be encoded', () => {
    const func = makeFunc('setLimit', 'write', 'nonpayable', [{ name: 'limit', type: 'uint256' }]);
    renderForm(func, { devNodeKind: 'anvil', devAccounts: DEV_ACCOUNTS });

    const button = screen.getByTestId('dev-send-button');
    expect(button).toBeDisabled();
    expect(button.getAttribute('title')).toBeTruthy();

    fireEvent.click(button);
    expect(sendFromNodeAccount).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('limit (uint256)'), { target: { value: '5' } });
    expect(button).toBeEnabled();
  });

  it('is hidden for read functions', () => {
    renderForm(makeFunc('totalSupply', 'read'), {
      devNodeKind: 'anvil',
      devAccounts: DEV_ACCOUNTS,
    });

    expect(screen.queryByTestId('dev-send-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dev-send-account')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dev-send-hint')).not.toBeInTheDocument();
  });

  it('is hidden when the chain is not a dev node', () => {
    renderForm(makeFunc('pause', 'write'), {
      devNodeKind: null,
      devAccounts: DEV_ACCOUNTS,
    });

    expect(screen.queryByTestId('dev-send-button')).not.toBeInTheDocument();
  });

  it('is hidden when the node exposes no accounts', () => {
    renderForm(makeFunc('pause', 'write'), {
      devNodeKind: 'hardhat',
      devAccounts: [],
    });

    expect(screen.queryByTestId('dev-send-button')).not.toBeInTheDocument();
  });

  it('keeps the injected-wallet send button alongside the node send', () => {
    const wallet = makeWallet();
    renderForm(makeFunc('pause', 'write'), {
      walletProvider: wallet.provider,
      devNodeKind: 'anvil',
      devAccounts: DEV_ACCOUNTS,
    });

    expect(screen.getByRole('button', { name: 'Send with wallet' })).toBeEnabled();
    expect(screen.getByTestId('dev-send-button')).toBeEnabled();
  });
});
