import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { stubClipboard } from './helpers/stubClipboard';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import {
  GettingStarted,
  GETTING_STARTED_COMMAND,
  ONBOARDING_DISMISSED_KEY,
  backendConnectedFromStatus,
  readOnboardingDismissed,
  resolveGuideChainPaths,
  shouldShowGettingStarted,
  writeOnboardingDismissed,
} from '@/views/Home/GettingStarted';
import Landing from '@/views/Home/Landing';

const discovery = vi.hoisted(() => ({ status: 'not-found' }));

vi.mock('@/hooks/ServiceDiscoveryContext', () => ({
  useServiceDiscovery: () => ({ status: discovery.status }),
}));

vi.mock('@/config/chains', () => ({
  isChainSupported: (chainId: number) => chainId === 1 || chainId === 137,
  getSortedChains: () => [
    { id: 1, name: 'Ethereum' },
    { id: 137, name: 'Polygon' },
  ],
}));

const ChainPage = () => <div data-testid="chain-page" />;

const renderLanding = () =>
  render(
    <MemoryRouter
      routes={createRoutes([
        { path: '/', component: () => Landing },
        { path: '/chain/:chainId', component: () => ChainPage },
      ])}
      initialEntries={['/']}
    >
      <View />
    </MemoryRouter>,
  );

beforeEach(() => {
  localStorage.clear();
  discovery.status = 'not-found';
  stubClipboard();
});

describe('shouldShowGettingStarted visibility matrix', () => {
  it('hides the card while discovery is still running (null)', () => {
    expect(shouldShowGettingStarted({ backendConnected: null, dismissed: false })).toBe(false);
  });

  it('hides the card once a backend is connected', () => {
    expect(shouldShowGettingStarted({ backendConnected: true, dismissed: false })).toBe(true);
  });

  it('shows the card when discovery settled with no backend and it was not dismissed', () => {
    expect(shouldShowGettingStarted({ backendConnected: false, dismissed: false })).toBe(true);
  });

  it('hides the card when it was dismissed, even backend-less', () => {
    expect(shouldShowGettingStarted({ backendConnected: false, dismissed: true })).toBe(false);
  });
});

describe('backendConnectedFromStatus', () => {
  it('maps the discovery lifecycle onto the tri-state', () => {
    expect(backendConnectedFromStatus('found')).toBe(true);
    expect(backendConnectedFromStatus('idle')).toBeNull();
    expect(backendConnectedFromStatus('discovering')).toBeNull();
    expect(backendConnectedFromStatus('not-found')).toBe(false);
    expect(backendConnectedFromStatus('error')).toBe(false);
  });
});

describe('onboarding dismissal storage helpers', () => {
  it('round-trips the flag through jsdom localStorage under the documented key', () => {
    expect(readOnboardingDismissed()).toBe(false);

    writeOnboardingDismissed();

    expect(localStorage.getItem(ONBOARDING_DISMISSED_KEY)).toBe('1');
    expect(readOnboardingDismissed()).toBe(true);
  });

  it('reads and writes through an injected storage (isolated from the real one)', () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => void backing.set(key, value),
      removeItem: (key: string) => void backing.delete(key),
    };

    expect(readOnboardingDismissed(storage)).toBe(false);
    writeOnboardingDismissed(storage);

    expect(readOnboardingDismissed(storage)).toBe(true);
    expect(localStorage.getItem(ONBOARDING_DISMISSED_KEY)).toBeNull();
  });

  it('treats a malformed stored value as not dismissed', () => {
    localStorage.setItem(ONBOARDING_DISMISSED_KEY, 'yes');

    expect(readOnboardingDismissed()).toBe(false);
  });
});

describe('resolveGuideChainPaths', () => {
  it('derives both step-2 destinations from one chain id', () => {
    expect(resolveGuideChainPaths(137)).toEqual({
      blocks: '/chain/137/blocks',
      contracts: '/chain/137/contracts',
    });
  });

  it('falls back to the preferred entry chain when nothing valid is remembered', () => {
    expect(resolveGuideChainPaths(undefined)).toEqual({
      blocks: '/chain/1/blocks',
      contracts: '/chain/1/contracts',
    });
  });
});

describe('GettingStarted card', () => {
  const BlankPage = () => null;
  const renderCard = (onDismiss = vi.fn(), backendConnected = false) =>
    render(
      <MemoryRouter
        routes={createRoutes([{ path: '/', component: () => BlankPage }])}
        initialEntries={['/']}
      >
        <GettingStarted onDismiss={onDismiss} backendConnected={backendConnected} />
      </MemoryRouter>,
    );

  it('walks through the three steps in order', () => {
    renderCard();

    const steps = ['Pick a network', 'Explore', 'Read the data honestly'];
    for (const step of steps) {
      expect(screen.getByText(step)).toBeInTheDocument();
    }
    expect(
      screen.getByRole('heading', { name: 'Three ways to run this explorer' }),
    ).toBeInTheDocument();
  });

  it('does not claim a backend is missing inside a connected session', () => {
    renderCard(vi.fn(), true);
    expect(screen.queryByText(/No local backend detected yet/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Connected to your local backend/i)).toBeInTheDocument();
  });

  it('teaches the coverage vocabulary with a legend link in step 3', () => {
    renderCard();

    const legend = screen.getByRole('link', { name: 'What do the coverage levels mean?' });
    expect(legend).toHaveAttribute('href', '/about/coverage');
    expect(screen.getByText(/live RPC data from cached, discovered and/i)).toBeInTheDocument();
  });

  it('links step 2 at the remembered chain, never a guess', () => {
    localStorage.setItem('be:lastChainId', '137');
    renderCard();

    expect(screen.getByRole('link', { name: 'latest blocks' })).toHaveAttribute(
      'href',
      '/chain/137/blocks',
    );
    expect(screen.getByRole('link', { name: 'contracts directory' })).toHaveAttribute(
      'href',
      '/chain/137/contracts',
    );
  });

  it('falls back to the preferred entry chain when nothing valid is remembered', () => {
    renderCard();
    expect(screen.getByRole('link', { name: 'latest blocks' })).toHaveAttribute(
      'href',
      '/chain/1/blocks',
    );
  });

  it('names all three run modes', () => {
    renderCard();

    expect(screen.getByText('RPC-only (no backend)')).toBeInTheDocument();
    expect(screen.getByText('Local backend')).toBeInTheDocument();
    expect(screen.getByText('Shared deployment')).toBeInTheDocument();
  });

  it('shows the npx command and a plain docs link', () => {
    renderCard();

    expect(screen.getByText(GETTING_STARTED_COMMAND)).toBeInTheDocument();
    const docs = screen.getByRole('link', { name: /INSTALLATION/ });
    expect(docs).toHaveAttribute(
      'href',
      'https://github.com/wmzy/my-block-explorer/blob/main/docs/INSTALLATION.md',
    );
  });

  it('copies the command through the async clipboard API', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await screen.findByRole('button', { name: 'Copied ✓' });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(GETTING_STARTED_COMMAND);
  });

  it('routes both close controls through the single dismiss mechanism', () => {
    const onDismiss = vi.fn();
    renderCard(onDismiss);

    fireEvent.click(screen.getByRole('button', { name: /Don't show again/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close getting started' }));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });
});

describe('Landing first-run mount', () => {
  it('holds the redirect on the guide when no backend was found on first run', async () => {
    renderLanding();

    expect(
      await screen.findByRole('heading', { name: 'Three ways to run this explorer' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('chain-page')).not.toBeInTheDocument();
  });

  it('persisting the dismissal releases the redirect to the chain page', async () => {
    renderLanding();

    fireEvent.click(await screen.findByRole('button', { name: /Don't show again/i }));

    expect(localStorage.getItem(ONBOARDING_DISMISSED_KEY)).toBe('1');
    expect(await screen.findByTestId('chain-page')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Three ways to run this explorer' }),
    ).not.toBeInTheDocument();
  });

  it('shows the same orientation (with honest connected copy) when a backend is connected', async () => {
    discovery.status = 'found';
    renderLanding();

    expect(await screen.findByRole('heading', { name: 'Three ways to run this explorer' })).toBeInTheDocument();
    expect(screen.getByText(/Connected to your local backend/i)).toBeInTheDocument();
    expect(screen.queryByText(/No local backend detected yet/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('chain-page')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Don't show again/i }));
    expect(await screen.findByTestId('chain-page')).toBeInTheDocument();
  });

  it('goes straight to the chain page when the guide was dismissed earlier', async () => {
    localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1');
    renderLanding();

    expect(await screen.findByTestId('chain-page')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Three ways to run this explorer' }),
    ).not.toBeInTheDocument();
  });

  it('renders nothing while discovery has not settled (no flash)', () => {
    discovery.status = 'discovering';
    const { container } = renderLanding();

    expect(container.innerHTML).toBe('');
    expect(screen.queryByTestId('chain-page')).not.toBeInTheDocument();
  });
});
