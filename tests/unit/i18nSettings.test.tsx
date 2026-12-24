import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useControl } from 'react-use-control';
import { MemoryRouter, createRoutes } from '@native-router/react';
import RpcConfig from '@/components/RpcConfig';
import { LOCALE_STORAGE_KEY } from '@/util/storageKeys';
import { getLocale, setLocale } from '@/i18n/locale';

const { mockGetRpcConfigs, mockHttpGet } = vi.hoisted(() => ({
  mockGetRpcConfigs: vi.fn(),
  mockHttpGet: vi.fn(),
}));

vi.mock('@/util/rpcConfigService', () => ({
  getRpcConfigs: mockGetRpcConfigs,
  saveRpcConfig: vi.fn(),
  deleteRpcConfig: vi.fn(),
  testRpcConnection: vi.fn(),
}));

vi.mock('@/util/http', () => ({
  get: mockHttpGet,
}));

vi.mock('@/config/chains', () => ({
  getChainName: () => 'Ethereum',
}));

const BlankPage = () => null;
function OpenRpcConfig() {
  const [, , control] = useControl<boolean>(true);
  return (
    <MemoryRouter
      routes={createRoutes([{ path: '/about/coverage', component: () => BlankPage }])}
      initialEntries={['/about/coverage']}
    >
      <RpcConfig open={control} chainId={1} />
    </MemoryRouter>
  );
}

describe('RpcConfig language selector', () => {
  beforeEach(() => {
    mockGetRpcConfigs.mockReset().mockResolvedValue([]);
    mockHttpGet.mockReset().mockResolvedValue(undefined);
    localStorage.clear();
    setLocale('en');
  });

  it('defaults to English and lists both locales', async () => {
    render(<OpenRpcConfig />);

    const select = await screen.findByLabelText<HTMLSelectElement>('Display language');
    expect(select.value).toBe('en');
    expect([...select.options].map(o => [o.value, o.textContent])).toEqual([
      ['en', 'English'],
      ['zh-CN', '简体中文'],
    ]);
    expect(screen.getByRole('heading', { name: 'Language' })).toBeInTheDocument();
  });

  it('switches locale immediately, persists be:locale and updates <html lang>', async () => {
    render(<OpenRpcConfig />);

    const select = await screen.findByLabelText('Display language');
    fireEvent.change(select, { target: { value: 'zh-CN' } });

    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh-CN');
    expect(getLocale()).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    // The modal itself is subscribed via useLocale, so its language section re-renders in zh.
    expect(screen.getByRole('heading', { name: '语言' })).toBeInTheDocument();
    expect(screen.getByLabelText('显示语言')).toHaveValue('zh-CN');

    fireEvent.change(screen.getByLabelText('显示语言'), { target: { value: 'en' } });
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(getLocale()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('heading', { name: 'Language' })).toBeInTheDocument();
  });

  it('seeds the selector from the current locale', async () => {
    setLocale('zh-CN');
    render(<OpenRpcConfig />);

    expect(await screen.findByLabelText('显示语言')).toHaveValue('zh-CN');
  });
});
