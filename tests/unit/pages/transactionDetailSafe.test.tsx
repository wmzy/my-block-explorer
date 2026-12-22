import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { encodeFunctionData, parseAbi, toFunctionSelector, type Abi } from 'viem';
import '@testing-library/jest-dom';
import './helpers/txDetail/serviceMocks';
import './helpers/txDetail/signaturesMock';
import './helpers/copyableHashMock';
import './helpers/topNavigationMock';
import { createTxDetailChainsMock } from './helpers/txDetail/chainsMock';
import { hookResult, txFactory } from './helpers/txDetail/fixtures';
import { renderTransactionDetail } from './helpers/txDetail/renderTransactionDetail';

import { useContractSource } from '@/services/contracts';
import { useTransactionByHash } from '@/services/chainRpc';
import { useSignatures, type SignatureOutcome } from '@/services/signatures';

vi.mock('@/config/chains', () => createTxDetailChainsMock());

const SAFE = '0x416f52dbe63057bb993f0f0e3c7f5a9d2b1c8d4e';
const INNER_TARGET = '0x2222222222222222222222222222222222222222';

const safeExecAbi = parseAbi([
  'function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address payable refundReceiver, bytes signatures) payable returns (bool success)',
]);

const SIGNATURES: `0x${string}` = `0x${'ab'.repeat(130)}`;

const INNER_VALUE = 1_500_000_000_000_000_000n;

const innerTransferData: `0x${string}` = encodeFunctionData({
  abi: parseAbi(['function transfer(address to, uint256 amount) returns (bool)']),
  args: [INNER_TARGET, 1_000_000n],
});
const innerSelector = innerTransferData.slice(0, 10).toLowerCase();

const encodeExec = (operation: 0 | 1): string =>
  encodeFunctionData({
    abi: safeExecAbi,
    args: [
      INNER_TARGET,
      INNER_VALUE,
      innerTransferData,
      operation,
      0n,
      0n,
      0n,
      '0x0000000000000000000000000000000000000000',
      '0x0000000000000000000000000000000000000000',
      SIGNATURES,
    ],
  });

const safeSourceResponse = {
  contractSource: {
    chainId: 1,
    address: SAFE,
    name: 'GnosisSafe',
    abi: JSON.stringify(safeExecAbi satisfies Abi),
    verificationStatus: 'verified',
  },
};

const makeTx = txFactory({ toAddress: SAFE, inputData: encodeExec(0) });

const resolvedTransfer: SignatureOutcome = {
  kind: 'function',
  signatures: ['transfer(address,uint256)'],
  source: 'openchain',
};

const renderDetail = () => renderTransactionDetail(undefined, { txListRoute: true });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx()));
  vi.mocked(useContractSource).mockReturnValue(hookResult(safeSourceResponse));
  vi.mocked(useSignatures).mockReturnValue({});
});

describe('TransactionDetail - Safe-style multisig decode', () => {
  it('renders the execTransaction card with inner-call link, honest title and caveat copy', async () => {
    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Safe-style Multisig (execTransaction)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not verify the target contract is a Gnosis Safe/),
    ).toBeInTheDocument();
    expect(screen.getByText(/0x6a761202 calldata selector/)).toBeInTheDocument();

    const targetLink = screen.getByRole('link', { name: INNER_TARGET });
    expect(targetLink).toHaveAttribute('href', `/chain/1/address/${INNER_TARGET}`);
  });

  it('shows the forwarded value, CALL badge, inner selector and signature-blob summary', async () => {
    vi.mocked(useSignatures).mockReturnValue({ [innerSelector]: resolvedTransfer });

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Safe-style Multisig (execTransaction)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('1.5000 ETH')).toBeInTheDocument();
    expect(screen.getByTitle(`${INNER_VALUE} wei`)).toBeInTheDocument();
    expect(screen.getByText('CALL')).toBeInTheDocument();

    expect(screen.getByText(innerSelector)).toBeInTheDocument();
    expect(screen.getByText('transfer(address,uint256)')).toBeInTheDocument();
    expect(screen.getByText('openchain')).toBeInTheDocument();

    expect(screen.getByText('≈2 signatures (130 bytes)')).toBeInTheDocument();
    expect(screen.getByTitle(SIGNATURES)).toBeInTheDocument();
  });

  it('feeds the inner selector into the page openchain lookup batch', async () => {
    renderDetail();

    await screen.findByRole('heading', { name: 'Safe-style Multisig (execTransaction)' });
    expect(useSignatures).toHaveBeenCalledWith(expect.arrayContaining([innerSelector]));
  });

  it('renders the DELEGATECALL operation for a delegate inner call', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ inputData: encodeExec(1) })),
    );
    vi.mocked(useSignatures).mockReturnValue({ [innerSelector]: resolvedTransfer });

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Safe-style Multisig (execTransaction)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('DELEGATECALL')).toBeInTheDocument();
    expect(screen.queryByText('CALL')).not.toBeInTheDocument();
  });

  it('renders no Safe card for a plain native transfer', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ inputData: '0x', value: '1000000000000000000' })),
    );

    renderDetail();

    expect(await screen.findByText('1.0000 ETH')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Safe-style Multisig (execTransaction)' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/0x6a761202 calldata selector/)).not.toBeInTheDocument();
  });

  it('renders no Safe card for non-execTransaction contract calldata', async () => {
    const erc20Call = encodeFunctionData({
      abi: parseAbi(['function approve(address spender, uint256 amount) returns (bool)']),
      args: [INNER_TARGET, 1n],
    });
    expect(erc20Call.slice(0, 10)).not.toBe('0x6a761202');
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ inputData: erc20Call })));

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Function Call' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Safe-style Multisig (execTransaction)' }),
    ).not.toBeInTheDocument();
  });

  it('states the plain-transfer inner method when the Safe call forwards no data', async () => {
    const plainInner = encodeFunctionData({
      abi: safeExecAbi,
      args: [
        INNER_TARGET,
        INNER_VALUE,
        '0x',
        0,
        0n,
        0n,
        0n,
        '0x0000000000000000000000000000000000000000',
        '0x0000000000000000000000000000000000000000',
        SIGNATURES,
      ],
    });
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ inputData: plainInner })));

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Safe-style Multisig (execTransaction)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('None (native transfer)')).toBeInTheDocument();
  });
});

describe('fixture sanity', () => {
  it('uses the canonical ERC-20 transfer selector', () => {
    expect(innerSelector).toBe(toFunctionSelector('transfer(address,uint256)'));
  });
});
