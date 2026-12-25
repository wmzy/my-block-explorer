import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { setLocale } from '@/i18n/locale';
import type { MetadataPackStatus } from '@/types/metadata';

const { mockUseMetadataPacks } = vi.hoisted(() => ({
  mockUseMetadataPacks: vi.fn(),
}));

vi.mock('@/services/metadataPacks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/metadataPacks')>();
  return {
    ...actual,
    useMetadataPacks: () => mockUseMetadataPacks(),
  };
});

vi.mock('@/services/labels', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/labels')>();
  return {
    ...actual,
    downloadLabelsCsv: vi.fn(),
    importLabelsCsv: vi.fn(),
  };
});

import { MetadataPacksCard } from '@/views/OpsMetadataPacksCard';

const INSTALLED: MetadataPackStatus = {
  id: 'openchain',
  name: 'OpenChain',
  description: 'Public signature names.',
  source: 'OpenChain',
  sourceUrl: 'https://example.test/openchain',
  license: 'CC0-1.0',
  notes: 'Shipped in the catalog only.',
  datasets: [
    { label: 'ethereum.csv', chainId: 1, url: 'https://example.test/eth.csv' },
    { label: 'polygon.csv', chainId: 137, url: 'https://example.test/poly.csv' },
  ],
  installed: true,
  installedAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-20T09:00:00.000Z',
  itemCount: 1234,
  inCatalog: true,
};

beforeEach(() => {
  mockUseMetadataPacks.mockReturnValue({
    data: { packs: [INSTALLED] },
    loading: false,
    error: undefined,
    fetching: false,
    refetch: vi.fn(),
  });
});

describe('i18n W5 metadata packs card', () => {
  it('renders in Chinese and switches live back to English', () => {
    render(<MetadataPacksCard />);

    expect(screen.getByText('Metadata packs')).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByText('元数据包')).toBeInTheDocument();
    expect(screen.getByText('标签 CSV')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出标签 CSV' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导入标签 CSV…' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新安装' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除' })).toBeInTheDocument();

    const row = screen.getByTestId('ops-pack-row');
    expect(within(row).getByText('2 个数据集 · 链 1, 137')).toBeInTheDocument();
    expect(within(row).getByTestId('ops-pack-status').textContent).toMatch(
      /^已安装 · 1,234 个条目 · 更新于 /,
    );
    expect(within(row).getByText('来源')).toBeInTheDocument();
    expect(within(row).getByText('许可证')).toBeInTheDocument();
    expect(within(row).getByText('数据集')).toBeInTheDocument();
    expect(within(row).getByText('条目')).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByText('Metadata packs')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reinstall' })).toBeInTheDocument();
  });
});
