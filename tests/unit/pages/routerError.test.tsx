import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';

import RouterError from '@/views/RouterError';
import { LAST_CHAIN_STORAGE_KEY } from '@/views/Home/Landing';
import { ApiError } from '@/util/apiError';

vi.mock('haze-ui', async () => {
  const React = await import('react');
  return {
    Title: (props: { level?: number; children?: React.ReactNode }) =>
      React.createElement(`h${props.level ?? 3}`, {}, props.children),
    Alert: ({ children }: { children?: React.ReactNode }) =>
      React.createElement('div', { role: 'alert' }, children),
    Button: ({
      children,
      onClick,
      disabled,
    }: {
      children?: React.ReactNode;
      onClick?: () => void;
      disabled?: boolean;
    }) => React.createElement('button', { onClick, disabled }, children),
  };
});

const mockReconnect = vi.fn(async (): Promise<{ url: string } | null> => null);
vi.mock('@/hooks/ServiceDiscoveryContext', () => ({
  useServiceDiscovery: () => ({ reconnect: mockReconnect }),
}));

const NullView = () => null;

const renderError = () =>
  render(
    <MemoryRouter
      routes={createRoutes([{ path: '/', component: () => NullView }])}
      initialEntries={['/']}
    >
      <RouterError error={new Error('resolver exploded')} />
    </MemoryRouter>,
  );

describe('RouterError view', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('links back to the remembered chain by name', () => {
    localStorage.setItem(LAST_CHAIN_STORAGE_KEY, '137');
    renderError();

    const link = screen.getByRole('link', { name: 'Back to Polygon' });
    expect(link).toHaveAttribute('href', '/chain/137');
    expect(screen.getByText('resolver exploded')).toBeInTheDocument();
  });

  it('derives the crashed route chain from the failed deep link over memory', () => {
    window.history.pushState({}, '', '/chain/137/blocks');
    renderError();

    expect(screen.getByRole('link', { name: 'Back to Polygon' })).toHaveAttribute(
      'href',
      '/chain/137',
    );
  });

  it('prefers the crashed route chain even when another chain is remembered', () => {
    localStorage.setItem(LAST_CHAIN_STORAGE_KEY, '1');
    window.history.pushState({}, '', '/chain/137/block/5');
    renderError();

    expect(screen.getByRole('link', { name: 'Back to Polygon' })).toHaveAttribute(
      'href',
      '/chain/137',
    );
  });

  it('falls back to the remembered chain when the crashed route chain is unsupported', () => {
    localStorage.setItem(LAST_CHAIN_STORAGE_KEY, '137');
    window.history.pushState({}, '', '/chain/999999/blocks');
    renderError();

    expect(screen.getByRole('link', { name: 'Back to Polygon' })).toHaveAttribute(
      'href',
      '/chain/137',
    );
  });

  it('falls back to Ethereum mainnet when nothing valid is remembered', () => {
    renderError();

    expect(screen.getByRole('link', { name: 'Back to Ethereum' })).toHaveAttribute(
      'href',
      '/chain/1',
    );
  });

  it('ignores a remembered value that is not a supported chain', () => {
    localStorage.setItem(LAST_CHAIN_STORAGE_KEY, '999999');
    renderError();

    expect(screen.getByRole('link', { name: 'Back to Ethereum' })).toHaveAttribute(
      'href',
      '/chain/1',
    );
  });

  it('ignores a non-numeric chain segment in the crashed path', () => {
    window.history.pushState({}, '', '/chain/not-a-number/blocks');
    renderError();

    expect(screen.getByRole('link', { name: 'Back to Ethereum' })).toHaveAttribute(
      'href',
      '/chain/1',
    );
  });

  it('attributes not-a-contract 404s to the address, with the address page as the way out', () => {
    window.history.pushState(
      {},
      '',
      '/chain/137/contract/0x4bcc950dba937772a68cdbe7847c0de5c2fdeec5',
    );
    render(
      <MemoryRouter
        routes={createRoutes([{ path: '/', component: () => NullView }])}
        initialEntries={['/']}
      >
        <RouterError
          error={
            new ApiError('Address 0x4bcc… is not a contract on chain 137', 404, 'not_a_contract')
          }
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /This address is not a contract/i }));
    expect(screen.getByRole('link', { name: /View as address/i })).toHaveAttribute(
      'href',
      '/chain/137/address/0x4bcc950dba937772a68cdbe7847c0de5c2fdeec5',
    );
    expect(screen.queryByText(/Something went wrong/)).not.toBeInTheDocument();
    expect(screen.queryByText(/unverified/i)).not.toBeInTheDocument();
  });

  it('renders the not-a-contract card without a view-as-address link when the crashed path carries no address', () => {
    window.history.pushState({}, '', '/chain/137/blocks');
    render(
      <MemoryRouter
        routes={createRoutes([{ path: '/', component: () => NullView }])}
        initialEntries={['/']}
      >
        <RouterError error={new ApiError('Address is not a contract', 404, 'not_a_contract')} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /This address is not a contract/i }));
    expect(screen.queryByRole('link', { name: /View as address/i })).not.toBeInTheDocument();
  });

  it('attributes backend-unreachable loader failures to the missing backend', () => {
    render(
      <MemoryRouter
        routes={createRoutes([{ path: '/', component: () => NullView }])}
        initialEntries={['/']}
      >
        <RouterError error={new ApiError('Backend not connected — indexed data unavailable', 0)} />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Backend offline/i)).toBeInTheDocument();
    expect(screen.getByText(/npx my-block-explorer/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry connection/i })).toBeInTheDocument();
    expect(screen.queryByText(/Something went wrong/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Backend not connected/)).not.toBeInTheDocument();
  });

  it('keeps ordinary loader failures on the generic card', () => {
    renderError();

    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('resolver exploded')).toBeInTheDocument();
    expect(screen.queryByText(/Backend offline/i)).not.toBeInTheDocument();
  });

  it('offers a retry for a transient (non-verdict) failure', () => {
    renderError();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
