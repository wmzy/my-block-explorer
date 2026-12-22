import { vi } from 'vitest';
// Importing the handle also registers the mocks it belongs to.
import { mockReconnect } from './verifyPanelMocks';
import { post, del } from '@/util/http';
import {
  useContractCreation,
  useContractSource,
  useStorageLayout,
} from '@/services/contracts';
import Contract from '@/views/Contract';
import { renderAtRoutes } from '../renderAtRoutes';

export const VERIFY_ADDRESS = '0xabc0000000000000000000000000000000000001';

export const unverifiedSourceResponse = {
  contractSource: {
    chainId: 1,
    address: VERIFY_ADDRESS,
    sourceCode: '',
    abi: '',
    verificationStatus: 'unverified',
    verificationSource: 'none',
    lastChecked: '2026-01-01T00:00:00Z',
  },
};

// `as unknown as never`: one shape satisfies every mocked hook's return type.
export const mockHookResult = (data: unknown) =>
  ({ data, loading: false, error: undefined, refetch: vi.fn() }) as unknown as never;

export const renderContractView = (path: string) =>
  renderAtRoutes(path, [
    { path: '/chain/:chainId/contract/:address', component: () => Contract },
  ]);

export const resetVerifyPanelState = () => {
  sessionStorage.clear();
  localStorage.clear();
  vi.mocked(post).mockReset();
  vi.mocked(post).mockResolvedValue({});
  vi.mocked(del).mockReset();
  vi.mocked(del).mockResolvedValue({});
  mockReconnect.mockReset();
  mockReconnect.mockResolvedValue(null);
  vi.mocked(useContractSource).mockReturnValue(mockHookResult(unverifiedSourceResponse));
  vi.mocked(useContractCreation).mockReturnValue(mockHookResult({ found: false }));
  vi.mocked(useStorageLayout).mockReturnValue(mockHookResult(undefined));
};
