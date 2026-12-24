import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, createRoutes } from '@native-router/react';

import RouterError from '@/views/RouterError';
import { LAST_CHAIN_STORAGE_KEY } from '@/views/Home/Landing';
import { setLocale } from '@/i18n/locale';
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

vi.mock('@/hooks/ServiceDiscoveryContext', () => ({
  useServiceDiscovery: () => ({ reconnect: vi.fn(async () => null) }),
}));

const NullView = () => null;
const routeStub = () => createRoutes([{ path: '/', component: () => NullView }]);

beforeEach(() => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
});

describe('RouterError (zh-CN)', () => {
  it('localizes the not-a-contract card with the chain name and address escape hatch', () => {
    setLocale('zh-CN');
    localStorage.setItem(LAST_CHAIN_STORAGE_KEY, '137');
    window.history.pushState(
      {},
      '',
      '/chain/137/contract/0x4bcc950dba937772a68cdbe7847c0de5c2fdeec5',
    );

    render(
      <MemoryRouter routes={routeStub()} initialEntries={['/']}>
        <RouterError error={new ApiError('Address is not a contract', 404, 'not_a_contract')} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: '此地址不是合约' })).toBeInTheDocument();
    expect(screen.getByText(/它在 Polygon 上没有链上代码/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '作为地址查看 →' })).toHaveAttribute(
      'href',
      '/chain/137/address/0x4bcc950dba937772a68cdbe7847c0de5c2fdeec5',
    );
    expect(screen.getByRole('link', { name: '返回 Polygon' })).toHaveAttribute(
      'href',
      '/chain/137',
    );
  });

  it('localizes the generic failure card', () => {
    setLocale('zh-CN');
    localStorage.setItem(LAST_CHAIN_STORAGE_KEY, '137');

    render(
      <MemoryRouter routes={routeStub()} initialEntries={['/']}>
        <RouterError error={new Error('resolver exploded')} />
      </MemoryRouter>,
    );

    expect(screen.getByText('出错了')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
    expect(screen.getByText('resolver exploded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回 Polygon' })).toHaveAttribute(
      'href',
      '/chain/137',
    );
  });
});
