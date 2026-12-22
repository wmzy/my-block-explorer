import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import './helpers/txDetail/serviceMocks';
import './helpers/copyableHashMock';
import './helpers/topNavigationMock';
import { createTxDetailChainsMock } from './helpers/txDetail/chainsMock';
import {
  RECIPIENT as TO,
  SENDER as FROM,
  hookResult,
  txFactory,
} from './helpers/txDetail/fixtures';
import {
  renderTransactionDetail as renderDetail,
} from './helpers/txDetail/renderTransactionDetail';

import { useContractSource } from '@/services/contracts';
import { useTransactionByHash } from '@/services/chainRpc';
import { useTokenMetadata, type TokenMetadata } from '@/services/tokenMetadata';
import type { DecodedTokenTransfer } from '@/util/tokenTransferDecode';

vi.mock('@/services/tokenMetadata', () => ({
  useTokenMetadata: vi.fn(),
}));

vi.mock('@/config/chains', () =>
  createTxDetailChainsMock({ popularChains: [{ id: 1, name: 'Ethereum' }] }),
);

const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';

const usdtTransfer: DecodedTokenTransfer = {
  kind: 'erc20',
  token: USDT,
  from: FROM,
  to: TO,
  value: '103870000',
};

const nftTransfer: DecodedTokenTransfer = {
  kind: 'erc721',
  token: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  from: FROM,
  to: TO,
  tokenId: '12345',
};

const erc1155Single: DecodedTokenTransfer = {
  kind: 'erc1155_single',
  token: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  from: FROM,
  to: TO,
  id: '5',
  amount: '3',
};

const erc1155Batch: DecodedTokenTransfer = {
  kind: 'erc1155_batch',
  token: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  from: FROM,
  to: TO,
  ids: ['5', '6'],
  amounts: ['3', '2'],
};

const makeTx = txFactory({ toAddress: TO });

const usdtMetadata = (): Map<string, TokenMetadata> =>
  new Map([[USDT.toLowerCase(), { symbol: 'USDT', decimals: 6 }]]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx()));
  vi.mocked(useContractSource).mockReturnValue(hookResult({}));
});

describe('Token Transfers card', () => {
  it('renders From → To rows with human-readable amounts once metadata lands', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ tokenTransfers: [usdtTransfer] })),
    );
    vi.mocked(useTokenMetadata).mockReturnValue(usdtMetadata());

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Token Transfers' })).toBeInTheDocument();
    expect(screen.getByText('103.8700 USDT')).toBeInTheDocument();
    const fromLinks = screen.getAllByRole('link', { name: new RegExp(FROM.slice(0, 8)) });
    expect(fromLinks.some(link => link.getAttribute('href') === `/chain/1/address/${FROM}`)).toBe(
      true,
    );
    expect(screen.getByRole('link', { name: new RegExp(USDT.slice(0, 8)) })).toHaveAttribute(
      'href',
      `/chain/1/contract/${USDT}`,
    );
  });

  it('shows raw base units until metadata lands, then never invents a symbol', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ tokenTransfers: [usdtTransfer] })),
    );
    vi.mocked(useTokenMetadata).mockReturnValue(undefined);

    renderDetail();

    expect(await screen.findByText('103870000 (raw units)')).toBeInTheDocument();
    expect(screen.queryByText('103.8700 USDT')).not.toBeInTheDocument();
  });

  it('renders ERC-721 tokenId and ERC-1155 id×amount rows', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ tokenTransfers: [nftTransfer, erc1155Single, erc1155Batch] })),
    );
    vi.mocked(useTokenMetadata).mockReturnValue(new Map());

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Token Transfers' })).toBeInTheDocument();
    expect(screen.getByText('Token ID 12345')).toBeInTheDocument();
    expect(screen.getByText('ID 5 × 3')).toBeInTheDocument();
    expect(screen.getByText('ID 5 × 3 • ID 6 × 2')).toBeInTheDocument();
  });

  it('does not render the card when the transaction has no token transfers', async () => {
    vi.mocked(useTokenMetadata).mockReturnValue(undefined);

    renderDetail();

    expect(await screen.findByText('Transaction Type')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Token Transfers' })).not.toBeInTheDocument();
    expect(useTokenMetadata).not.toHaveBeenCalled();
  });
});

describe('EIP-7702 Authorizations card', () => {
  const DELEGATE = '0x63c0c19a282a1b52b07dd5a65b58948a07dae32b';
  const AUTHORITY = '0x4D516eF6D95d80D66C9a79c8B67e296fe851C8Cd';

  it('lists authority → delegate pairs with view/contract links', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          type: 4,
          authorizationList: [
            { chainId: '1', address: DELEGATE, nonce: '7', authority: AUTHORITY },
          ],
        }),
      ),
    );
    vi.mocked(useTokenMetadata).mockReturnValue(new Map());

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'EIP-7702 Authorizations' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(AUTHORITY.slice(0, 8)) })).toHaveAttribute(
      'href',
      `/chain/1/address/${AUTHORITY}`,
    );
    expect(screen.getByRole('link', { name: new RegExp(DELEGATE.slice(0, 8)) })).toHaveAttribute(
      'href',
      `/chain/1/contract/${DELEGATE}`,
    );
  });

  it('states an absent authority honestly instead of guessing it', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          type: 4,
          authorizationList: [{ chainId: '1', address: DELEGATE, nonce: '7' }],
        }),
      ),
    );
    vi.mocked(useTokenMetadata).mockReturnValue(new Map());

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'EIP-7702 Authorizations' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Not reported by node')).toBeInTheDocument();
  });
});
