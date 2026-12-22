import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';
import { UnsupportedChainState } from '@/views/Home/UnsupportedChainState';
import { redirectReplace } from '@/views/Home/Landing';
import { ensureCustomChainsLoaded } from '@/services/customChains';

vi.mock('@/views/Home/Landing', () => ({
  getPreferredChainId: () => 1,
  redirectReplace: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/services/customChains', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/customChains')>();
  return { ...actual, ensureCustomChainsLoaded: vi.fn(() => Promise.resolve()) };
});

const ZORA_ID = 7777777;

const stateView = (chainId: number, rawChainId?: string) =>
  function StateView() {
    return <UnsupportedChainState chainId={chainId} rawChainId={rawChainId} />;
  };

const renderState = (chainId: number, rawChainId?: string) =>
  render(
    <MemoryRouter
      routes={createRoutes([
        { path: '/chain/:chainId', component: () => stateView(chainId, rawChainId) },
      ])}
      initialEntries={['/chain/1']}
    >
      <View />
    </MemoryRouter>,
  );

describe('UnsupportedChainState lazy-registry recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('recovers a real viem chain once the lazy registry loads', async () => {
    renderState(ZORA_ID);

    expect(await screen.findByText(`Resolving chain ID ${ZORA_ID}…`)).toBeInTheDocument();
    expect(screen.queryByText(/Chain not supported/)).not.toBeInTheDocument();

    await vi.waitFor(() => {
      expect(redirectReplace).toHaveBeenCalledWith(expect.anything(), `/chain/${ZORA_ID}`);
    });
    expect(screen.getByText(/Opening chain/)).toBeInTheDocument();
    expect(screen.queryByText(/Chain not supported/)).not.toBeInTheDocument();
  });

  it('keeps the honest unsupported verdict for ids viem does not ship', async () => {
    renderState(2 ** 40);

    expect(await screen.findByText(/Chain not supported/)).toBeInTheDocument();
    expect(screen.getByText(/chain ID 1099511627776/)).toBeInTheDocument();
    expect(redirectReplace).not.toHaveBeenCalled();
  });

  it('renders the invalid-param verdict without waiting on either registry', async () => {
    renderState(0, 'abc');

    expect(await screen.findByText(/Invalid chain ID/)).toBeInTheDocument();
    expect(screen.getByText(/"abc" is not a valid chain ID/)).toBeInTheDocument();
    expect(ensureCustomChainsLoaded).not.toHaveBeenCalled();
  });
});
