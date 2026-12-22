import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import './helpers/txDetail/serviceMocks';
import './helpers/txDetail/signaturesMock';
import './helpers/topNavigationMock';
import { createTxDetailChainsMock } from './helpers/txDetail/chainsMock';
import { RECIPIENT, hookResult, txFactory } from './helpers/txDetail/fixtures';
import {
  fnSelector,
  inputData,
  makeTransferLog,
  parsedTransferFunctionAbi as parsedAbi,
  transferTopic0,
} from './helpers/txDetail/erc20Transfer';
import { renderTransactionDetail } from './helpers/txDetail/renderTransactionDetail';

import { useContractSource } from '@/services/contracts';
import { useTransactionByHash } from '@/services/chainRpc';
import { useSignatures, type SignatureOutcome } from '@/services/signatures';

vi.mock('@/components/ui/CopyableHash', () => ({
  CopyableHash: ({ value }: { value: string }) => <span>{value}</span>,
}));

vi.mock('@/config/chains', () =>
  createTxDetailChainsMock({
    getChainName: () => 'Ethereum',
    getChainInfo: (chainId: number) => (chainId === 1 ? { id: 1, name: 'Ethereum' } : null),
  }),
);

const TOKEN = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd';
const transferLog = makeTransferLog(TOKEN);

const makeTx = txFactory({ toAddress: TOKEN, inputData });

const mockOutcomes = (outcomes: Record<string, SignatureOutcome>) =>
  vi.mocked(useSignatures).mockReturnValue(outcomes);

const renderDetail = () => renderTransactionDetail(undefined, { txListRoute: true });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx()));
  vi.mocked(useContractSource).mockReturnValue(
    hookResult(undefined, new Error('Request failed with status code 404')),
  );
  mockOutcomes({});
});

describe('TransactionDetail - openchain signature enrichment', () => {
  it('renders resolved names for an undecoded selector and topic0 with provenance chips', async () => {
    mockOutcomes({
      [fnSelector]: {
        kind: 'function',
        signatures: ['transfer(address,uint256)', 'foo(bytes32)'],
        source: 'openchain',
      },
      [transferTopic0.toLowerCase()]: {
        kind: 'event',
        signatures: ['Transfer(address,address,uint256)'],
        source: 'openchain',
      },
    });
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ logs: [transferLog] })));

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Function Call' })).toBeInTheDocument();
    expect(screen.getByText(fnSelector)).toBeInTheDocument();
    expect(screen.getByText('transfer(address,uint256)')).toBeInTheDocument();
    expect(screen.getByText('(+1 more)')).toBeInTheDocument();

    expect(await screen.findByRole('heading', { name: 'Event Logs' })).toBeInTheDocument();
    expect(screen.getByText('Transfer(address,address,uint256)')).toBeInTheDocument();
    const topic0Link = screen.getByRole('link', { name: new RegExp(transferTopic0.slice(2)) });
    expect(topic0Link).toHaveAttribute(
      'href',
      `https://openchain.xyz/signatures?query=${transferTopic0}`,
    );

    expect(screen.getAllByText('openchain')).toHaveLength(2);
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
  });

  it('leaves the raw rendering untouched when the lookup is unavailable or empty', async () => {
    mockOutcomes({
      [fnSelector]: { unavailable: true },
      [transferTopic0.toLowerCase()]: { kind: 'event', signatures: [], notFound: true },
    });
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ logs: [transferLog] })));

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Function Call' })).toBeInTheDocument();
    expect(screen.getByText(fnSelector)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Event Logs' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(transferTopic0.slice(2)) }));
    expect(screen.queryByText('transfer(address,uint256)')).not.toBeInTheDocument();
    expect(screen.queryByText('Transfer(address,address,uint256)')).not.toBeInTheDocument();
    expect(screen.queryByText('openchain')).not.toBeInTheDocument();
    expect(screen.queryByText(/\(\+\d+ more\)/)).not.toBeInTheDocument();
  });

  it('does not decorate the ABI-decoded path with database names', async () => {
    vi.mocked(useContractSource).mockReturnValue(
      hookResult({
        contractSource: {
          abi: JSON.stringify([
            ...parsedAbi,
            {
              type: 'event',
              name: 'Transfer',
              inputs: [
                { name: 'from', type: 'address', indexed: true },
                { name: 'to', type: 'address', indexed: true },
                { name: 'value', type: 'uint256', indexed: false },
              ],
            },
          ]),
        },
      }),
    );
    vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx({ logs: [transferLog] })));
    mockOutcomes({
      [fnSelector]: {
        kind: 'function',
        signatures: ['transfer(address,uint256)'],
        source: 'openchain',
      },
    });

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Function Call' })).toBeInTheDocument();
    expect(screen.getByText(`transfer(${RECIPIENT}, 1000000)`)).toBeInTheDocument();
    expect(screen.queryByText('openchain')).not.toBeInTheDocument();
    expect(screen.queryByText('(+1 more)')).not.toBeInTheDocument();
  });
});
