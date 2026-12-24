import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

vi.mock('@native-router/react', () => ({
  useRouter: () => ({ name: 'mock-router' }),
}));

vi.mock('@/services/devNode', () => ({
  useDevNode: () => ({
    checking: false,
    probe: { status: 'dev' },
  }),
}));

import { NavLinks } from '@/components/topNavigation/NavLinks';
import { setLocale } from '@/i18n/locale';

describe('NavLinks (i18n)', () => {
  it('renders the English labels by default and switches to zh-CN live', () => {
    // Route pages are cached by @native-router's View element, so NavLinks itself
    // subscribes to the locale store (useLocale) — no harness needed.
    render(<NavLinks currentChainId={1} />);

    expect(screen.getByRole('button', { name: 'Blocks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'SQL console (admin)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ops overview (admin)' })).toBeInTheDocument();

    act(() => {
      setLocale('zh-CN');
    });

    expect(screen.getByRole('button', { name: '区块' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '交易' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '待处理' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '广播' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开发' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '合约' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '代币' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '图表' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '工具' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '帮助' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'SQL 控制台（管理员）' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '运维概览（管理员）' })).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByRole('button', { name: 'Blocks' })).toBeInTheDocument();
  });
});
