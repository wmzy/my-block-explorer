import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { CONTRACT } from './pages/helpers/token/interactFixtures';
import { renderCallForm } from './pages/helpers/token/callFormHarness';
import { stubClipboard } from './pages/helpers/stubClipboard';
import { encodeFunctionData } from 'viem';
import type { Abi, AbiFunction } from 'viem';

import { getDefaultRpcUrl } from '@/config/chains';
import type { EnhancedContractFunction } from '@/util/contractAbi';
import type { ContractFunctionInput } from '@/types/contractInteraction';

const ADDR_A = '0x1111111111111111111111111111111111111111';
const ADDR_B = '0x2222222222222222222222222222222222222222';
const RPC_1 = getDefaultRpcUrl(1);

type TestFunction = EnhancedContractFunction;

const makeFunc = (inputs: ContractFunctionInput[], name = 'f'): TestFunction => ({
  name,
  type: 'function',
  inputs,
  outputs: [],
  stateMutability: 'view',
  interactionType: 'read',
  source: 'impl',
});

const makeWriteFunc = (inputs: ContractFunctionInput[], name = 'f'): TestFunction => ({
  name,
  type: 'function',
  inputs,
  outputs: [],
  stateMutability: 'payable',
  interactionType: 'write',
  source: 'impl',
});

const renderTransferWriteWithClipboard = (writeText: (text: string) => Promise<void>) => {
  stubClipboard(writeText);
  const func = makeWriteFunc(
    [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    'transfer',
  );
  renderForm(func, { contractAddress: CONTRACT });
};

function renderForm(
  func: TestFunction,
  options?: { contractAddress?: string; chainId?: number; abi?: Abi },
) {
  const onCall = vi.fn();
  renderCallForm(func, onCall, options);
  return onCall;
}

describe('FunctionCallForm composite arguments', () => {
  it('submits address[] input as a real array in both input syntaxes', () => {
    const func = makeFunc([{ name: 'addrs', type: 'address[]' }], 'batchSend');
    const onCall = renderForm(func);

    const field = screen.getByLabelText('addrs (address[])');
    fireEvent.change(field, { target: { value: `["${ADDR_A}","${ADDR_B}"]` } });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(onCall).toHaveBeenCalledWith(
      func,
      [[ADDR_A, ADDR_B]],
      [`["${ADDR_A}","${ADDR_B}"]`],
      undefined,
      undefined,
      undefined,
    );

    fireEvent.change(field, { target: { value: `${ADDR_A},${ADDR_B}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(onCall).toHaveBeenLastCalledWith(
      func,
      [[ADDR_A, ADDR_B]],
      [`${ADDR_A},${ADDR_B}`],
      undefined,
      undefined,
      undefined,
    );
  });

  it('submits tuple input as a positional array', () => {
    const func = makeFunc(
      [
        {
          name: 'p',
          type: 'tuple',
          components: [
            { name: 'x', type: 'uint256' },
            { name: 'y', type: 'address' },
          ],
        },
      ],
      'move',
    );
    const onCall = renderForm(func);

    fireEvent.change(screen.getByLabelText('p (tuple)'), {
      target: { value: `5,${ADDR_A}` },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(onCall).toHaveBeenCalledWith(
      func,
      [['5', ADDR_A]],
      [`5,${ADDR_A}`],
      undefined,
      undefined,
      undefined,
    );
  });

  it('renders the element-level error inline and blocks the submit', async () => {
    const onCall = renderForm(makeFunc([{ name: 'addrs', type: 'address[]' }], 'batchSend'));

    fireEvent.change(screen.getByLabelText('addrs (address[])'), {
      target: { value: `${ADDR_A},nope` },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(await screen.findByText('addrs[1]: invalid address')).toBeInTheDocument();
    expect(onCall).not.toHaveBeenCalled();
  });

  it('names the component inside tuple validation errors', async () => {
    const onCall = renderForm(
      makeFunc(
        [
          {
            name: 'p',
            type: 'tuple',
            components: [
              { name: 'x', type: 'uint256' },
              { name: 'y', type: 'address' },
            ],
          },
        ],
        'move',
      ),
    );

    fireEvent.change(screen.getByLabelText('p (tuple)'), {
      target: { value: '5,nope' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(await screen.findByText('p.y: invalid address')).toBeInTheDocument();
    expect(onCall).not.toHaveBeenCalled();
  });

  it('clears the field error once the input is corrected', async () => {
    renderForm(makeFunc([{ name: 'to', type: 'address' }], 'claim'));

    const field = screen.getByLabelText('to (address)');
    fireEvent.change(field, { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));
    expect(await screen.findByText('to: invalid address')).toBeInTheDocument();

    fireEvent.change(field, { target: { value: ADDR_A } });
    expect(screen.queryByText('to: invalid address')).not.toBeInTheDocument();
  });
});

describe('FunctionCallForm trailing-optional rule', () => {
  const transferAbi = [
    {
      type: 'function',
      name: 'transfer',
      stateMutability: 'nonpayable',
      inputs: [
        { name: 'to', type: 'address' },
        { name: 'amount', type: 'uint256' },
      ],
      outputs: [],
    },
    {
      type: 'function',
      name: 'transfer',
      stateMutability: 'nonpayable',
      inputs: [
        { name: 'to', type: 'address' },
        { name: 'amount', type: 'uint256' },
        { name: 'data', type: 'bytes' },
      ],
      outputs: [],
    },
  ] satisfies Abi;

  const transfer3 = makeFunc(
    [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'data', type: 'bytes' },
    ],
    'transfer',
  );

  it('omits an empty trailing input when the abi has the shorter overload', () => {
    const onCall = renderForm(transfer3, { abi: transferAbi });

    expect(screen.getByLabelText('data (bytes)')).toHaveAttribute('placeholder', 'Enter bytes');

    fireEvent.change(screen.getByLabelText('to (address)'), { target: { value: ADDR_A } });
    fireEvent.change(screen.getByLabelText('amount (uint256)'), { target: { value: '5' } });

    expect(screen.getByLabelText('data (bytes)')).toHaveAttribute(
      'placeholder',
      'optional — leave empty to omit',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(onCall).toHaveBeenCalledWith(
      transfer3,
      [ADDR_A, '5'],
      [ADDR_A, '5', ''],
      undefined,
      undefined,
      undefined,
    );
  });

  it('never promises omission while the filled count matches no overload', () => {
    renderForm(transfer3, { abi: transferAbi });

    fireEvent.change(screen.getByLabelText('to (address)'), { target: { value: ADDR_A } });
    expect(screen.getByLabelText('amount (uint256)')).toHaveAttribute(
      'placeholder',
      'Enter uint256',
    );
    expect(screen.getByLabelText('data (bytes)')).toHaveAttribute('placeholder', 'Enter bytes');
  });

  it('does not advertise omission without an abi to consult', async () => {
    const func = makeFunc(
      [
        { name: 'owner', type: 'address' },
        { name: 'amount', type: 'uint256' },
      ],
      'setOwner',
    );
    renderForm(func);

    expect(screen.getByLabelText('owner (address)')).toHaveAttribute(
      'placeholder',
      'Enter address',
    );
    expect(screen.getByLabelText('amount (uint256)')).toHaveAttribute(
      'placeholder',
      'Enter uint256',
    );

    fireEvent.change(screen.getByLabelText('owner (address)'), {
      target: { value: ADDR_A },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(await screen.findByText('amount: required')).toBeInTheDocument();
  });

  it('blocks an empty submit of a single-input function at the field level', async () => {
    const balanceOfAbi = [
      {
        type: 'function',
        name: 'balanceOf',
        stateMutability: 'view',
        inputs: [{ name: 'account', type: 'address' }],
        outputs: [{ name: '', type: 'uint256' }],
      },
    ] satisfies Abi;
    const balanceOf = makeFunc([{ name: 'account', type: 'address' }], 'balanceOf');
    const onCall = renderForm(balanceOf, {
      abi: balanceOfAbi,
      contractAddress: CONTRACT,
    });

    expect(screen.getByLabelText('account (address)')).toHaveAttribute(
      'placeholder',
      'Enter address',
    );
    expect(screen.getByRole('button', { name: 'Copy as cast' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(await screen.findByText('account: required')).toBeInTheDocument();
    expect(onCall).not.toHaveBeenCalled();
  });

  it('blocks a non-trailing empty input with a required error', async () => {
    const onCall = renderForm(transfer3, { abi: transferAbi });

    fireEvent.change(screen.getByLabelText('amount (uint256)'), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Query' }));

    expect(await screen.findByText('to: required')).toBeInTheDocument();
    expect(onCall).not.toHaveBeenCalled();
  });
});

describe('FunctionCallForm from-address validation', () => {
  const func = makeWriteFunc([], 'deposit');

  const fromField = () => screen.getByPlaceholderText('0x...');

  it('flags a malformed From inline and blocks the simulate', async () => {
    const onCall = renderForm(func);

    fireEvent.change(fromField(), { target: { value: '0x123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simulate' }));

    expect(await screen.findByText('invalid address')).toBeInTheDocument();
    expect(onCall).not.toHaveBeenCalled();

    fireEvent.change(fromField(), { target: { value: ADDR_A } });
    expect(screen.queryByText('invalid address')).not.toBeInTheDocument();
  });

  it('submits a valid From trimmed', () => {
    const onCall = renderForm(func);

    fireEvent.change(fromField(), { target: { value: `  ${ADDR_A}  ` } });
    fireEvent.click(screen.getByRole('button', { name: 'Simulate' }));

    expect(onCall).toHaveBeenCalledWith(func, [], [], undefined, ADDR_A, undefined);
  });

  it('keeps From optional — empty submits as undefined', () => {
    const onCall = renderForm(func);

    fireEvent.click(screen.getByRole('button', { name: 'Simulate' }));

    expect(onCall).toHaveBeenCalledWith(func, [], [], undefined, undefined, undefined);
  });
});

describe('FunctionCallForm chain-native value unit', () => {
  const func = makeWriteFunc([], 'deposit');

  it('labels the payable value field with the chain native symbol', () => {
    renderForm(func, { chainId: 137 });

    expect(screen.getByLabelText('Value (POL)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Value (ETH)')).not.toBeInTheDocument();
  });
});

describe('FunctionCallForm cast copy actions', () => {
  const castButton = () => screen.getByRole('button', { name: 'Copy as cast' });
  const calldataButton = () => screen.getByRole('button', { name: 'Copy calldata' });

  it('copies a runnable cast call command for the filled args', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    stubClipboard(writeText);
    const func = makeFunc([{ name: 'who', type: 'address' }], 'balanceOf');
    renderForm(func, { contractAddress: CONTRACT });

    fireEvent.change(screen.getByLabelText('who (address)'), { target: { value: ADDR_A } });
    fireEvent.click(castButton());

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(
      `cast call ${CONTRACT} "balanceOf(address)" ${ADDR_A} --rpc-url ${RPC_1}`,
    );
    expect(await screen.findByRole('button', { name: 'Copied ✓' })).toBeInTheDocument();
  });

  it('discloses the default-public-RPC caveat in the enabled tooltip', () => {
    renderForm(makeFunc([{ name: 'who', type: 'address' }], 'balanceOf'), {
      contractAddress: CONTRACT,
    });

    fireEvent.change(screen.getByLabelText('who (address)'), { target: { value: ADDR_A } });

    expect(castButton()).toHaveAttribute(
      'title',
      expect.stringContaining('uses the chain\'s default public RPC'),
    );
  });

  it('copies the send variant with the key placeholder for write functions', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    renderTransferWriteWithClipboard(writeText);

    fireEvent.change(screen.getByLabelText('to (address)'), { target: { value: ADDR_A } });
    fireEvent.change(screen.getByLabelText('amount (uint256)'), { target: { value: '100' } });
    fireEvent.click(castButton());

    expect(writeText).toHaveBeenCalledWith(
      `cast send ${CONTRACT} "transfer(address,uint256)" ${ADDR_A} 100 ` +
      `--rpc-url ${RPC_1} --private-key <ENTER_YOUR_KEY>`,
    );
  });

  it('switches to the encoded-calldata form for array args and copies the raw bytes', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    stubClipboard(writeText);
    const func = makeFunc([{ name: 'owners', type: 'address[]' }], 'getOwners');
    renderForm(func, { contractAddress: CONTRACT });

    fireEvent.change(screen.getByLabelText('owners (address[])'), {
      target: { value: `${ADDR_A},${ADDR_B}` },
    });
    fireEvent.click(castButton());

    const expectedAbi: AbiFunction[] = [
      {
        type: 'function',
        name: 'getOwners',
        stateMutability: 'view',
        inputs: [{ name: 'owners', type: 'address[]' }],
        outputs: [],
      },
    ];
    const expected = encodeFunctionData({
      abi: expectedAbi,
      functionName: 'getOwners',
      args: [[ADDR_A, ADDR_B]],
    });
    expect(writeText).toHaveBeenCalledWith(`cast call ${CONTRACT} ${expected} --rpc-url ${RPC_1}`);

    fireEvent.click(calldataButton());
    expect(writeText).toHaveBeenLastCalledWith(expected);
  });

  it('disables the copy actions with the offending field as tooltip while args are invalid', () => {
    const func = makeFunc(
      [
        { name: 'owner', type: 'address' },
        { name: 'amount', type: 'uint256' },
      ],
      'info',
    );
    renderForm(func, { contractAddress: CONTRACT });

    fireEvent.change(screen.getByLabelText('owner (address)'), { target: { value: 'nope' } });
    expect(castButton()).toBeDisabled();
    expect(calldataButton()).toBeDisabled();
    expect(castButton()).toHaveAttribute('title', 'owner: invalid address');

    fireEvent.change(screen.getByLabelText('owner (address)'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('amount (uint256)'), { target: { value: '5' } });
    expect(castButton()).toHaveAttribute('title', 'owner: required');

    fireEvent.change(screen.getByLabelText('owner (address)'), { target: { value: ADDR_A } });
    expect(castButton()).toBeEnabled();
    expect(calldataButton()).toBeEnabled();
  });

  it('is disabled when the contract address is not provided', () => {
    renderForm(makeFunc([{ name: 'who', type: 'address' }], 'balanceOf'));

    expect(castButton()).toBeDisabled();
    expect(castButton()).toHaveAttribute('title', 'contract address unavailable');
  });

  it('reports a failed clipboard honestly instead of claiming success', async () => {
    stubClipboard(undefined);
    renderForm(makeFunc([], 'decimals'), { contractAddress: CONTRACT });

    fireEvent.click(castButton());

    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copied ✓' })).not.toBeInTheDocument();
  });
});

describe('FunctionCallForm viem copy action', () => {
  const viemButton = () => screen.getByRole('button', { name: 'Copy as viem' });

  it('renders beside the cast actions and copies a read snippet', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    stubClipboard(writeText);
    const func = makeFunc(
      [
        { name: 'who', type: 'address' },
        { name: 'amount', type: 'uint256' },
      ],
      'balanceOf',
    );
    renderForm(func, { contractAddress: CONTRACT });

    expect(viemButton()).toBeInTheDocument();
    expect(viemButton()).toBeDisabled();

    fireEvent.change(screen.getByLabelText('who (address)'), { target: { value: ADDR_A } });
    fireEvent.change(screen.getByLabelText('amount (uint256)'), { target: { value: '1000' } });
    fireEvent.click(viemButton());

    expect(writeText).toHaveBeenCalledTimes(1);
    const script = writeText.mock.calls[0][0];
    expect(script).toContain('createPublicClient');
    expect(script).toContain('await client.readContract({');
    expect(script).toContain(`address: '${CONTRACT}'`);
    expect(script).toContain('functionName: \'balanceOf\'');
    expect(script).toContain('1000n');
    expect(script).not.toContain('writeContract');
    expect(await screen.findByRole('button', { name: 'Copied ✓' })).toBeInTheDocument();
  });

  it('copies a wallet write snippet with the key placeholder and wei value', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    renderTransferWriteWithClipboard(writeText);

    fireEvent.change(screen.getByLabelText('to (address)'), { target: { value: ADDR_A } });
    fireEvent.change(screen.getByLabelText('amount (uint256)'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Value (ETH)'), { target: { value: '0.1' } });
    fireEvent.click(viemButton());

    const script = writeText.mock.calls[0][0];
    expect(script).toContain('createWalletClient');
    expect(script).toContain('privateKeyToAccount(\'<ENTER_YOUR_KEY>\')');
    expect(script).toContain('await client.writeContract({');
    expect(script).toContain('value: 100000000000000000n,');
  });

  it('disables with the offending field as tooltip while args are incomplete', () => {
    const func = makeFunc([{ name: 'who', type: 'address' }], 'balanceOf');
    renderForm(func, { contractAddress: CONTRACT });

    expect(viemButton()).toBeDisabled();
    expect(viemButton()).toHaveAttribute('title', 'who: required');

    fireEvent.change(screen.getByLabelText('who (address)'), { target: { value: 'nope' } });
    expect(viemButton()).toHaveAttribute('title', 'who: invalid address');

    fireEvent.change(screen.getByLabelText('who (address)'), { target: { value: ADDR_A } });
    expect(viemButton()).toBeEnabled();
  });

  it('embeds the panel abi error entries in the snippet', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    stubClipboard(writeText);
    const func = makeFunc([{ name: 'who', type: 'address' }], 'balanceOf');
    renderForm(func, {
      contractAddress: CONTRACT,
      abi: [
        {
          type: 'function',
          name: 'balanceOf',
          stateMutability: 'view',
          inputs: [{ name: 'who', type: 'address' }],
          outputs: [],
        },
        { type: 'error', name: 'Denied', inputs: [] },
      ] satisfies Abi,
    });

    fireEvent.change(screen.getByLabelText('who (address)'), { target: { value: ADDR_A } });
    fireEvent.click(viemButton());

    const script = writeText.mock.calls[0][0];
    expect(script).toContain('"type": "error"');
    expect(script).toContain('"name": "Denied"');
  });
});
