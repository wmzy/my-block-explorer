import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { MetadataPacksResponse } from '@/types/metadata';
import { setApiBase } from '@/util/apiBase';
import { TokenLogo } from '@/components/ui/TokenLogo';
import { useMetadataPacks } from '@/services/metadataPacks';

vi.mock('@/services/metadataPacks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/metadataPacks')>();
  return { ...actual, useMetadataPacks: vi.fn() };
});

const mockUseMetadataPacks = vi.mocked(useMetadataPacks);

const BASE = 'http://unit.test:1';
const ADDRESS = '0xabcdef0123456789abcdef0123456789abcdef01';

const packsWith = (installed: boolean): MetadataPacksResponse => ({
  packs: [
    {
      id: 'token-logos',
      name: 'Token logos',
      description: 'logos',
      source: 'Trust Wallet',
      sourceUrl: 'https://example.test/logos',
      license: 'MIT',
      notes: '',
      datasets: [],
      installed,
      installedAt: installed ? '2026-12-24T10:00:00.000Z' : null,
      updatedAt: installed ? '2026-12-24T10:00:00.000Z' : null,
      itemCount: installed ? 10 : null,
      inCatalog: true,
    },
  ],
});

describe('TokenLogo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setApiBase(BASE);
    mockUseMetadataPacks.mockReturnValue({
      data: undefined,
      loading: false,
      error: undefined,
    } as unknown as ReturnType<typeof useMetadataPacks>);
  });

  afterEach(() => {
    setApiBase('');
  });

  it('renders nothing while the packs query has not settled', () => {
    mockUseMetadataPacks.mockReturnValue({
      data: undefined,
      loading: true,
      error: undefined,
    } as unknown as ReturnType<typeof useMetadataPacks>);

    const { container } = render(<TokenLogo chainId={1} address={ADDRESS} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the packs query failed', () => {
    mockUseMetadataPacks.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('backend down'),
    } as unknown as ReturnType<typeof useMetadataPacks>);

    const { container } = render(<TokenLogo chainId={1} address={ADDRESS} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the token-logos pack is not installed (UI identical to before)', () => {
    mockUseMetadataPacks.mockReturnValue({
      data: packsWith(false),
      loading: false,
      error: undefined,
    } as unknown as ReturnType<typeof useMetadataPacks>);

    const { container } = render(<TokenLogo chainId={1} address={ADDRESS} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders the backend logo img with the API URL once the pack is installed', () => {
    mockUseMetadataPacks.mockReturnValue({
      data: packsWith(true),
      loading: false,
      error: undefined,
    } as unknown as ReturnType<typeof useMetadataPacks>);

    render(<TokenLogo chainId={137} address={ADDRESS} />);

    const img = screen.getByTestId('token-logo');
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', `${BASE}/api/chains/137/tokens/${ADDRESS}/logo`);
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('width', '18');
    expect(img).toHaveAttribute('height', '18');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('decoding', 'async');
  });

  it('honours a custom size and test id', () => {
    mockUseMetadataPacks.mockReturnValue({
      data: packsWith(true),
      loading: false,
      error: undefined,
    } as unknown as ReturnType<typeof useMetadataPacks>);

    render(<TokenLogo chainId={1} address={ADDRESS} size={32} testId="token-header-logo" />);

    const img = screen.getByTestId('token-header-logo');
    expect(img).toHaveAttribute('width', '32');
    expect(img).toHaveAttribute('height', '32');
    expect(img.style.width).toBe('32px');
    expect(img.style.height).toBe('32px');
  });

  it('hides itself when the image fails to load', () => {
    mockUseMetadataPacks.mockReturnValue({
      data: packsWith(true),
      loading: false,
      error: undefined,
    } as unknown as ReturnType<typeof useMetadataPacks>);

    render(<TokenLogo chainId={1} address={ADDRESS} />);
    fireEvent.error(screen.getByTestId('token-logo'));

    expect(screen.queryByTestId('token-logo')).not.toBeInTheDocument();
  });

  it('a different token URL renders again after an earlier image failed', () => {
    mockUseMetadataPacks.mockReturnValue({
      data: packsWith(true),
      loading: false,
      error: undefined,
    } as unknown as ReturnType<typeof useMetadataPacks>);

    const { rerender } = render(<TokenLogo chainId={1} address={ADDRESS} />);
    fireEvent.error(screen.getByTestId('token-logo'));
    expect(screen.queryByTestId('token-logo')).not.toBeInTheDocument();

    const other = '0x1111111111111111111111111111111111111111';
    rerender(<TokenLogo chainId={1} address={other} />);

    expect(screen.getByTestId('token-logo')).toHaveAttribute(
      'src',
      `${BASE}/api/chains/1/tokens/${other}/logo`,
    );
  });
});
