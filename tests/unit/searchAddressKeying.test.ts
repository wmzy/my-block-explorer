import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getAddress } from 'viem';
import { createSearchService } from '@/services/SearchService';

const { okBlock, okTx, addressInfoMock } = vi.hoisted(() => ({
  okBlock: {
    getBlockByNumber: vi.fn(() => Promise.resolve(null)),
    getBlockByHash: vi.fn(() => Promise.resolve(null)),
    getLatestBlock: vi.fn(() => Promise.resolve({ number: 42n, hash: `0x${'a'.repeat(64)}` })),
  },
  okTx: {
    getTransactionByHash: vi.fn(() => Promise.resolve(null)),
    getLatestTransactions: vi.fn(() => Promise.resolve({ transactions: [], total: 0 })),
  },
  addressInfoMock: vi.fn((_chainId: number, _address: string) =>
    Promise.resolve({ isContract: false }),
  ),
}));

vi.mock('@/services/BlockService', () => ({ blockService: okBlock }));
vi.mock('@/services/TransactionService', () => ({ transactionService: okTx }));
vi.mock('@/services/AddressService', () => ({ addressService: { getAddressInfo: addressInfoMock } }));

const service = () =>
  createSearchService({
    blockService: okBlock as never,
    transactionService: okTx,
    addressService: { getAddressInfo: addressInfoMock } as never,
  });

const VITALIK = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const LOWER_VITALIK = VITALIK.toLowerCase();
const BAD_CHECKSUM = '0xD8da6BF26964af9d7eEd9E03E53415D37aA96045';

describe('searchService address keying', () => {
  beforeEach(() => {
    addressInfoMock.mockClear();
  });

  it('resolves every casing to the same checksummed storage key', async () => {
    const svc = service();

    await svc.search(1, LOWER_VITALIK);
    await svc.search(1, VITALIK.toUpperCase().replace('0X', '0x'));

    const keys = addressInfoMock.mock.calls.map(([, address]) => address);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).toBe(getAddress(VITALIK));
  });

  it('still resolves the already-checksummed spelling unchanged', async () => {
    const svc = service();
    const result = await svc.search(1, VITALIK);
    expect(result.found).toBe(true);
    expect(addressInfoMock).toHaveBeenCalledWith(1, VITALIK);
  });

  it('agrees with the address route on a bad checksum', async () => {
    const svc = service();
    const result = await svc.search(1, BAD_CHECKSUM);
    expect(result.found).toBe(false);
    expect(addressInfoMock).not.toHaveBeenCalled();
  });
});
