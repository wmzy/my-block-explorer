import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import './pages/helpers/txDetail/serviceMocks';
import './pages/helpers/txDetail/signaturesNothingResolvedMock';
import './pages/helpers/copyableHashMock';
import './pages/helpers/topNavigationMock';
import { createTxDetailChainsMock } from './pages/helpers/txDetail/chainsMock';
import { TX_HASH, hookResult, txFactory } from './pages/helpers/txDetail/fixtures';
import { renderTransactionDetail } from './pages/helpers/txDetail/renderTransactionDetail';

import { VALUE_UNIT_STORAGE_KEY, setValueUnit } from '@/util/units';
import { useContractSource } from '@/services/contracts';
import { useTransactionByHash } from '@/services/chainRpc';

vi.mock('@/config/chains', () =>
  createTxDetailChainsMock({
    getChainName: (chainId: number) =>
      chainId === 1 ? 'Ethereum' : chainId === 137 ? 'Polygon' : `Chain ${chainId}`,
  }),
);

const BLOB_HASH_1 = `0x01${'aa'.repeat(31)}`;
const BLOB_HASH_2 = `0x01${'bb'.repeat(31)}`;

const makeTx = txFactory();

const renderDetail = (path?: string) => renderTransactionDetail(path, { txListRoute: true });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem(VALUE_UNIT_STORAGE_KEY);
  setValueUnit('native');
  vi.mocked(useTransactionByHash).mockReturnValue(hookResult(makeTx()));
  vi.mocked(useContractSource).mockReturnValue(hookResult(undefined));
});

describe('TransactionDetail blob sidecar rows', () => {
  it('renders count, both versioned hashes and the Blobscan link for a type-3 transaction', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(
        makeTx({
          type: 3,
          maxFeePerBlobGas: '50000000000',
          blobVersionedHashes: [BLOB_HASH_1, BLOB_HASH_2],
        }),
      ),
    );

    renderDetail();

    expect(await screen.findByText('EIP-4844 (Blob)')).toBeInTheDocument();

    const link = screen.getByRole('link', { name: /^View blobs on Blobscan/ });
    expect(link).toHaveAttribute('href', `https://blobscan.com/tx/${TX_HASH}`);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    expect(screen.getByText('2 blobs')).toBeInTheDocument();
    expect(screen.getByText(BLOB_HASH_1)).toBeInTheDocument();
    expect(screen.getByText(BLOB_HASH_2)).toBeInTheDocument();

    expect(screen.getByText(/External site, not part of this explorer/)).toBeInTheDocument();

    expect(screen.getByText('Max Fee Per Blob Gas')).toBeInTheDocument();
  });

  it('renders no blob rows for a type-2 transaction, even one carrying blob fields', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ blobVersionedHashes: [BLOB_HASH_1, BLOB_HASH_2] })),
    );

    renderDetail();

    expect(await screen.findByText('EIP-1559')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^View blobs on Blobscan/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Blob Versioned Hashes')).not.toBeInTheDocument();
    expect(screen.queryByText('Blob Payloads')).not.toBeInTheDocument();
    expect(screen.queryByText(BLOB_HASH_1)).not.toBeInTheDocument();
    expect(screen.queryByText(BLOB_HASH_2)).not.toBeInTheDocument();
  });

  it('keeps the Blobscan link and states the omission when a type-3 RPC omits the hashes', async () => {
    vi.mocked(useTransactionByHash).mockReturnValue(
      hookResult(makeTx({ type: 3, maxFeePerBlobGas: '50000000000' })),
    );

    renderDetail();

    const link = await screen.findByRole('link', { name: /^View blobs on Blobscan/ });
    expect(link).toHaveAttribute('href', `https://blobscan.com/tx/${TX_HASH}`);

    expect(screen.getByText('Not returned by this RPC')).toBeInTheDocument();
    expect(screen.queryByText(/^[0-9]+ blobs?$/)).not.toBeInTheDocument();
  });
});
