import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import {
  encodeAbiParameters,
  encodeErrorResult,
  encodeEventTopics,
  encodeFunctionData,
  getAddress,
  parseAbi,
  parseAbiParameters,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import '@testing-library/jest-dom';
import './helpers/txDetail/serviceMocks';
import './helpers/txDetail/signaturesNothingResolvedMock';
import './helpers/copyableHashMock';
import './helpers/topNavigationMock';
import { createTxDetailChainsMock } from './helpers/txDetail/chainsMock';
import {
  RECIPIENT,
  SENDER,
  TOKEN,
  TX_HASH,
  errorStringPayload,
  hookResult,
  txFactory,
} from './helpers/txDetail/fixtures';
import {
  AMOUNT,
  inputData,
  makeTransferLog,
  transferAbiJson as abiJson,
  transferTopic0,
} from './helpers/txDetail/erc20Transfer';
import {
  renderTransactionDetail as renderDetail,
} from './helpers/txDetail/renderTransactionDetail';

import { resetPricesForTests } from '@/services/prices';
import { useContractSource } from '@/services/contracts';
import { useTransactionByHash } from '@/services/chainRpc';
import { createRpcClient } from '@/util/realTimeData';
import { VALUE_UNIT_STORAGE_KEY, setValueUnit } from '@/util/units';

vi.mock('@/config/chains', () =>
  createTxDetailChainsMock({
    extra: { ensureBuiltInChainsLoaded: () => Promise.resolve() },
    getChainName: (chainId: number) =>
      chainId === 1 ? 'Ethereum' : chainId === 137 ? 'Polygon' : `Chain ${chainId}`,
    popularChains: [
      { id: 1, name: 'Ethereum' },
      { id: 137, name: 'Polygon' },
      { id: 8453, name: 'Base' },
      { id: 42161, name: 'Arbitrum One' },
      { id: 10, name: 'Optimism' },
    ],
  }),
);

const CREATED = '0x3333333333333333333333333333333333333333';

const transferLog = makeTransferLog(TOKEN);

const ENTRY_POINT_V07 = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
const ENTRY_POINT_V08 = '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108';
const AA_ACCOUNT = getAddress('0x5555555555555555555555555555555555555555');
const AA_ACCOUNT2 = getAddress('0x7777777777777777777777777777777777777777');
const AA_PAYMASTER = getAddress('0x4444444444444444444444444444444444444444');

const handleOpsAbi = parseAbi([
  'function handleOps((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] ops, address beneficiary)',
]);

const packedUserOp = (
  sender: Address,
  nonce: bigint,
  paymasterAndData: Hex,
): {
  sender: Address;
  nonce: bigint;
  initCode: Hex;
  callData: Hex;
  accountGasLimits: Hex;
  preVerificationGas: bigint;
  gasFees: Hex;
  paymasterAndData: Hex;
  signature: Hex;
} => ({
  sender,
  nonce,
  initCode: '0x',
  callData: `0x${'aa'.repeat(36)}`,
  accountGasLimits: toHex((50000n << 128n) | 100000n, { size: 32 }),
  preVerificationGas: 21000n,
  gasFees: toHex((2000000000n << 128n) | 20000000000n, { size: 32 }),
  paymasterAndData,
  signature: `0x${'ab'.repeat(65)}`,
});

const userOpEventAbi = parseAbi([
  'event UserOperationEvent(address indexed sender, address indexed paymaster, uint256 indexed nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
]);

type UserOpEventFixture = {
  sender: Address;
  nonce: bigint;
  paymaster?: Address;
  success: boolean;
  actualGasCost: bigint;
  actualGasUsed: bigint;
};

const userOpEventLog = (opts: UserOpEventFixture) => ({
  address: ENTRY_POINT_V07,
  topics: encodeEventTopics({
    abi: userOpEventAbi,
    eventName: 'UserOperationEvent',
    args: { sender: opts.sender, paymaster: opts.paymaster ?? zeroAddress, nonce: opts.nonce },
  }),
  data: encodeAbiParameters(
    parseAbiParameters('bool success, uint256 actualGasCost, uint256 actualGasUsed'),
    [opts.success, opts.actualGasCost, opts.actualGasUsed],
  ),
  logIndex: '0',
});

const userOpEventV8Log = (opts: UserOpEventFixture) => ({
  address: ENTRY_POINT_V08,
  topics: encodeEventTopics({
    abi: parseAbi([
      'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
    ]),
    eventName: 'UserOperationEvent',
    args: {
      userOpHash: `0x${'11'.repeat(32)}`,
      sender: opts.sender,
      paymaster: opts.paymaster ?? zeroAddress,
    },
  }),
  data: encodeAbiParameters(
    parseAbiParameters('uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed'),
    [opts.nonce, opts.success, opts.actualGasCost, opts.actualGasUsed],
  ),
  logIndex: '0',
});

const verifiedSourceResponse = {
  contractSource: {
    chainId: 1,
    address: TOKEN,
    name: 'TestToken',
    abi: abiJson,
    verificationStatus: 'verified',
  },
};

const makeTx = txFactory({ inputData });

const mockRpcClient = (call: ReturnType<typeof vi.fn>) => {
  vi.mocked(createRpcClient).mockResolvedValue({ call } as never);
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem(VALUE_UNIT_STORAGE_KEY);
  setValueUnit('native');
  vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx()));
  vi.mocked(useContractSource).mockReturnValue(hookResult(verifiedSourceResponse));
});

describe('TransactionDetail page', () => {
  it('renders selector, decoded function, raw input and decoded event logs for a verified contract call', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ logs: [transferLog] })));

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Function Call' })).toBeInTheDocument();
    expect(screen.getByText(inputData.slice(0, 10))).toBeInTheDocument();
    expect(screen.getByText(`transfer(${RECIPIENT}, 1000000)`)).toBeInTheDocument();
    expect(screen.getByText(inputData)).toBeInTheDocument();

    expect(await screen.findByRole('heading', { name: 'Event Logs' })).toBeInTheDocument();
    expect(
      screen.getByText(`Transfer(${SENDER}, ${RECIPIENT}, ${AMOUNT.toString()})`),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: SENDER })).toHaveAttribute(
      'href',
      `/chain/1/address/${SENDER}`,
    );
    const tokenLinks = screen.getAllByRole('link', { name: TOKEN });
    expect(tokenLinks.map(link => link.getAttribute('href'))).toEqual(
      expect.arrayContaining([`/chain/1/address/${TOKEN}`, `/chain/1/contract/${TOKEN}`]),
    );
  });

  it('degrades to raw-only for an unverified to-contract without error UI', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ logs: [transferLog] })));
    vi.mocked(useContractSource).mockReturnValue(
      hookResult(undefined, new Error('Request failed with status code 404')),
    );

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Function Call' })).toBeInTheDocument();
    expect(screen.getByText(inputData.slice(0, 10))).toBeInTheDocument();
    expect(screen.getByText(inputData)).toBeInTheDocument();
    expect(screen.queryByText('Function')).not.toBeInTheDocument();
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();

    expect(await screen.findByRole('heading', { name: 'Event Logs' })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(transferTopic0.slice(2)))).toBeInTheDocument();
    const topic0Link = screen.getByRole('link', { name: new RegExp(transferTopic0.slice(2)) });
    expect(topic0Link).toHaveAttribute(
      'href',
      `https://openchain.xyz/signatures?query=${transferTopic0}`,
    );
    expect(topic0Link).toHaveAttribute('target', '_blank');
    expect(topic0Link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('decodes the revert reason of a failed transaction from a replayed call', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ status: 0 })));
    vi.mocked(useContractSource).mockReturnValue(hookResult(undefined));
    const inner = Object.assign(new Error('RPC error'), {
      data: errorStringPayload('Insufficient balance'),
    });
    const rpcError = new Error('execution reverted', { cause: inner });
    mockRpcClient(vi.fn().mockRejectedValue(rpcError));

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Revert Reason (best effort)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Insufficient balance')).toBeInTheDocument();
  });

  it('decodes a custom error of a failed transaction when the ABI is verified', async () => {
    const revertAbi = parseAbi([
      'function transfer(address to, uint256 amount) returns (bool)',
      'error InsufficientBalance(uint256 available, uint256 required)',
    ]);
    const revertData = encodeErrorResult({
      abi: revertAbi,
      errorName: 'InsufficientBalance',
      args: [100n, 250n],
    });

    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ status: 0 })));
    vi.mocked(useContractSource).mockReturnValue(
      hookResult({
        contractSource: {
          chainId: 1,
          address: TOKEN,
          name: 'TestToken',
          abi: JSON.stringify(revertAbi),
          verificationStatus: 'verified',
        },
      }),
    );
    const inner = Object.assign(new Error('RPC error'), { data: revertData });
    mockRpcClient(vi.fn().mockRejectedValue(new Error('execution reverted', { cause: inner })));

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Revert Reason (best effort)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('InsufficientBalance(100, 250)')).toBeInTheDocument();
    expect(screen.getByText(/Replayed against end-of-block state/)).toBeInTheDocument();
    expect(screen.getByTitle(revertData)).toBeInTheDocument();
  });

  it('reports an honest unavailable note when the replay resolves without reverting', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ status: 0 })));
    vi.mocked(useContractSource).mockReturnValue(hookResult(undefined));
    mockRpcClient(vi.fn().mockResolvedValue('0x'));

    renderDetail();

    expect(await screen.findByText(/Reason unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/archive state/)).toBeInTheDocument();
  });

  it('links the created contract address of a contract-creation transaction', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ toAddress: '', inputData: '0x', contractAddress: CREATED })),
    );

    renderDetail();

    expect(await screen.findByText('Created Contract')).toBeInTheDocument();
    expect(screen.getByText('Contract Creation')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: CREATED });
    expect(link).toHaveAttribute('href', `/chain/1/contract/${CREATED}`);
    expect(screen.queryByRole('heading', { name: 'Function Call' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Event Logs' })).not.toBeInTheDocument();
  });

  it('splits the not-found card into the three real causes, each with its own recovery path', async () => {
    const refetch = vi.fn();
    vi.mocked(useTransactionByHash).mockReturnValue({
      data: undefined,
      loading: false,
      error: {
        name: 'TransactionNotFoundError',
        message: `Transaction with hash "${TX_HASH}" could not be found.`,
      },
      refetch,
    } as unknown as never);

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Transaction Not Found' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'No transaction with this hash is known to Ethereum. This usually means one of three things:',
      ),
    ).toBeInTheDocument();

    const truncatedHash = `${TX_HASH.slice(0, 10)}…${TX_HASH.slice(-8)}`;
    expect(screen.getByText(truncatedHash)).toBeInTheDocument();

    expect(screen.getByText('Still pending.')).toBeInTheDocument();
    expect(screen.getByText('Different network.')).toBeInTheDocument();
    expect(screen.getByText('Reorged out.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'try again' }));
    expect(refetch).toHaveBeenCalled();

    const searchLink = screen.getByRole('link', { name: 'search across chains' });
    expect(searchLink).toHaveAttribute('href', '/search');
    expect(screen.queryByRole('button', { name: 'Ethereum' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Polygon' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Base' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Arbitrum One' })).toBeInTheDocument();
    const blockListLink = screen.getByRole('link', { name: 'the block list' });
    expect(blockListLink).toHaveAttribute('href', '/chain/1/blocks');

    fireEvent.click(screen.getByRole('button', { name: 'Polygon' }));
    expect(await screen.findByText(/Chain not supported/)).toBeInTheDocument();

    expect(screen.queryByText(/could not be found/)).not.toBeInTheDocument();
  });

  it('keeps the raw error state for genuine RPC failures', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(undefined, new Error('RPC connection refused')),
    );

    renderDetail();

    expect(await screen.findByText('RPC connection refused')).toBeInTheDocument();
    expect(screen.queryByText(/Transaction not found on/)).not.toBeInTheDocument();
  });

  it('renders the unsupported-chain recovery state with CTAs instead of a bare error', async () => {
    renderDetail(`/chain/999/tx/${TX_HASH}`);

    expect(await screen.findByText(/Chain not supported/)).toBeInTheDocument();
    expect(screen.getByText(/chain ID 999/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Mainnet' })).toHaveAttribute('href', '/chain/1');
    expect(screen.getByRole('heading', { name: 'Open a supported chain' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Polygon/ })).toHaveAttribute('href', '/chain/137');
  });

  it('renders a pending transaction with Pending block rows instead of 0', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          blockNumber: null,
          transactionIndex: null,
          status: -1,
          timestamp: undefined,
          gasUsed: undefined,
          effectiveGasPrice: undefined,
        }),
      ),
    );

    renderDetail();

    const pendings = await screen.findAllByText('Pending');
    expect(pendings.length).toBe(3);
    expect(screen.queryByText('Transaction Type 0')).not.toBeInTheDocument();
    expect(screen.queryByText(/^0$/)).not.toBeInTheDocument();
    expect(screen.queryByText('Timestamp')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Revert Reason (best effort)' }),
    ).not.toBeInTheDocument();
  });

  it('links the Block Number row to the block page for a mined tx', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx()));
    renderDetail();

    const link = await screen.findByRole('link', { name: '18,000,001' });
    expect(link).toHaveAttribute('href', '/chain/1/block/18000001');
  });

  it('mounts the Raw JSON appendix: pending tx fetches its tx object and states the absent receipt', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          blockNumber: null,
          transactionIndex: null,
          status: -1,
          gasUsed: undefined,
        }),
      ),
    );
    vi.mocked(useContractSource).mockReturnValue(hookResult(undefined));
    const request = vi.fn().mockResolvedValue({ hash: TX_HASH, blockNumber: null });
    vi.mocked(createRpcClient).mockResolvedValue({ request } as never);

    renderDetail();

    expect(request).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('raw-json-header'));

    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(request).toHaveBeenCalledWith(
      { method: 'eth_getTransactionByHash', params: [TX_HASH] },
      expect.anything(),
    );
    expect(
      await screen.findByText('No receipt yet — the transaction is still pending'),
    ).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('labels type-4 transactions EIP-7702', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ type: 4 })));

    renderDetail();

    expect(await screen.findByText('EIP-7702')).toBeInTheDocument();
  });

  it('shows the shared dust-value floor with the exact wei on the title', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ value: '1', timestamp: '2024-01-01T00:00:00Z' })),
    );

    renderDetail();

    expect(await screen.findByText('<0.0001 ETH')).toBeInTheDocument();
    expect(screen.getByTitle('1 wei')).toBeInTheDocument();
    expect(screen.queryByText('0.000000 ETH')).not.toBeInTheDocument();
  });

  it('appends the USD value beside the native amount when the native coin is priced', async () => {
    resetPricesForTests();
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ value: '1000000000000000000' })),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ coins: { 'coingecko:ethereum': { price: 2000 } } }),
      })),
    );

    try {
      renderDetail();

      expect(await screen.findByText('1.0000 ETH')).toBeInTheDocument();
      expect(screen.getByText('$2,000.00')).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
      resetPricesForTests();
    }
  });

  it('renders the Value row without any USD node when the price fetch fails', async () => {
    resetPricesForTests();
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ value: '1000000000000000000' })),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    try {
      renderDetail();

      expect(await screen.findByText('1.0000 ETH')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
      });
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
      resetPricesForTests();
    }
  });

  it('switches the Value and Transaction Fee rows via the unit toggle and persists the choice', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ value: '1000000000000000000' })),
    );

    renderDetail();

    expect(await screen.findByText('1.0000 ETH')).toBeInTheDocument();
    expect(screen.getByText('0.0006 ETH')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Gwei' }));

    expect(await screen.findByText('1,000,000,000 gwei')).toBeInTheDocument();
    expect(screen.getByText('600,000 gwei')).toBeInTheDocument();
    expect(screen.getByText('≈ 1.0000 ETH')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gwei' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem(VALUE_UNIT_STORAGE_KEY)).toBe('gwei');

    fireEvent.click(screen.getByRole('button', { name: 'Wei' }));

    expect(await screen.findByText('1,000,000,000,000,000,000 wei')).toBeInTheDocument();
    expect(localStorage.getItem(VALUE_UNIT_STORAGE_KEY)).toBe('wei');
  });

  it('renders the ERC-4337 card for a decoded v0.7 bundle: ops joined to event outcomes', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          toAddress: ENTRY_POINT_V07,
          inputData: encodeFunctionData({
            abi: handleOpsAbi,
            functionName: 'handleOps',
            args: [
              [
                packedUserOp(AA_ACCOUNT, 1234567n, '0x'),
                packedUserOp(AA_ACCOUNT2, 8n, `0x${AA_PAYMASTER.slice(2)}${'00'.repeat(32)}`),
              ],
              AA_ACCOUNT,
            ],
          }),
          logs: [
            userOpEventLog({
              sender: AA_ACCOUNT,
              nonce: 1234567n,
              success: true,
              actualGasCost: 400000000000000n,
              actualGasUsed: 25000n,
            }),
          ],
        }),
      ),
    );

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Account Abstraction (ERC-4337)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('2 UserOperations · EntryPoint v0.7')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: AA_ACCOUNT })).toHaveAttribute(
      'href',
      `/chain/1/address/${AA_ACCOUNT}`,
    );
    expect(screen.getByText('1,234,567')).toBeInTheDocument();
    expect(screen.getByText('✓ Success')).toBeInTheDocument();
    expect(screen.getByText('0.0004 ETH')).toBeInTheDocument();
    expect(screen.getByTitle('400000000000000 wei')).toBeInTheDocument();
    expect(screen.getByText('25,000')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: AA_PAYMASTER })).toHaveAttribute(
      'href',
      `/chain/1/address/${AA_PAYMASTER}`,
    );
    expect(screen.getByTitle('No UserOperationEvent matched this operation')).toBeInTheDocument();
    expect(screen.queryByText(/calldata not decodable/)).not.toBeInTheDocument();
  });

  it('falls back to event-derived rows with an honest note when the bundle calldata does not decode', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          toAddress: ENTRY_POINT_V07,
          inputData: '0xdeadbeef',
          logs: [
            userOpEventLog({
              sender: AA_ACCOUNT,
              nonce: 424242n,
              paymaster: AA_PAYMASTER,
              success: false,
              actualGasCost: 150000000000000n,
              actualGasUsed: 9000n,
            }),
          ],
        }),
      ),
    );

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Account Abstraction (ERC-4337)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('1 UserOperation · EntryPoint v0.7')).toBeInTheDocument();
    expect(
      screen.getByText('calldata not decodable — fields below from UserOperationEvent'),
    ).toBeInTheDocument();
    expect(screen.getByText('424,242')).toBeInTheDocument();
    expect(screen.getByText('✗ Failed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: AA_PAYMASTER })).toBeInTheDocument();
    expect(screen.getByText('9,000')).toBeInTheDocument();
  });

  it('renders no ERC-4337 card for transactions outside the EntryPoint', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ logs: [transferLog] })));

    renderDetail();

    expect((await screen.findAllByRole('heading', { name: 'Transaction Details' })).length).toBe(2);
    expect(
      screen.queryByRole('heading', { name: 'Account Abstraction (ERC-4337)' }),
    ).not.toBeInTheDocument();
  });

  it('renders no ERC-4337 card for an EntryPoint call without UserOperationEvents', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          toAddress: ENTRY_POINT_V07,
          inputData: encodeFunctionData({
            abi: handleOpsAbi,
            functionName: 'handleOps',
            args: [[packedUserOp(AA_ACCOUNT, 1n, '0x')], AA_ACCOUNT],
          }),
          logs: [],
        }),
      ),
    );

    renderDetail();

    expect((await screen.findAllByRole('heading', { name: 'Transaction Details' })).length).toBe(2);
    expect(
      screen.queryByRole('heading', { name: 'Account Abstraction (ERC-4337)' }),
    ).not.toBeInTheDocument();
  });

  it('labels a v0.8 EntryPoint bundle with its own event ABI (nonce in data, userOpHash in topics)', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          toAddress: ENTRY_POINT_V08,
          inputData: encodeFunctionData({
            abi: handleOpsAbi,
            functionName: 'handleOps',
            args: [[packedUserOp(AA_ACCOUNT, 5n, '0x')], AA_ACCOUNT],
          }),
          logs: [
            userOpEventV8Log({
              sender: AA_ACCOUNT,
              nonce: 5n,
              success: true,
              actualGasCost: 900000000000000n,
              actualGasUsed: 44000n,
            }),
          ],
        }),
      ),
    );

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Account Abstraction (ERC-4337)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('1 UserOperation · EntryPoint v0.8')).toBeInTheDocument();
    expect(screen.getByText('✓ Success')).toBeInTheDocument();
    expect(screen.getByText('0.0009 ETH')).toBeInTheDocument();
    expect(screen.getByText('44,000')).toBeInTheDocument();
  });
});
