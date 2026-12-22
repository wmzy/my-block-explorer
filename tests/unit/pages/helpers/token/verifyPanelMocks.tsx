import { vi } from 'vitest';

const { mockReconnect } = vi.hoisted(() => ({
  mockReconnect: vi.fn(async (): Promise<{ url: string } | null> => null),
}));

export { mockReconnect };

// Contract-view dependencies of the verify-panel suites. Import it BEFORE any
// `@/` import.
vi.mock('@/services/contracts', () => ({
  useContractSource: vi.fn(),
  useContractCreation: vi.fn(),
  useStorageLayout: vi.fn(),
}));

vi.mock('@/components/SourceCodeViewer', () => ({
  SourceCodeViewer: () => <div />,
}));

vi.mock('@/components/RpcConfig', () => ({
  default: () => <div />,
}));

// Keeps the real isBackendUnreachable (a pure predicate over ApiError that the
// panel's offline attribution branch depends on); only the network verbs are
// stubbed. `del` serves the manual panel's local-trust removal.
vi.mock('@/util/http', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/http')>();
  return {
    ...actual,
    post: vi.fn(async () => ({})),
    del: vi.fn(async () => ({})),
  };
});

// The view's on-chain proxy probe reaches the browser RPC client; the factory
// mock keeps it out of jsdom.
vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

vi.mock('@/hooks/ServiceDiscoveryContext', () => ({
  useServiceDiscovery: () => ({ reconnect: mockReconnect }),
}));
