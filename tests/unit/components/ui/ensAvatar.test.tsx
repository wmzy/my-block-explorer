import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { EnsAvatar } from '@/components/ui/EnsAvatar';
import { useEnsAvatar } from '@/services/ens';

vi.mock('@/services/ens', () => ({
  useEnsAvatar: vi.fn(),
}));

const mockUseEnsAvatar = vi.mocked(useEnsAvatar);

describe('EnsAvatar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseEnsAvatar.mockReturnValue({ data: null, loading: false });
  });

  it('renders nothing without a resolved name and asks the service with null', () => {
    const { container } = render(<EnsAvatar name={null} />);

    expect(container).toBeEmptyDOMElement();
    expect(mockUseEnsAvatar).toHaveBeenCalledWith(null);
  });

  it('renders nothing while the avatar lookup is loading', () => {
    mockUseEnsAvatar.mockReturnValue({ data: null, loading: true });

    const { container } = render(<EnsAvatar name="vitalik.eth" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the name has no avatar', () => {
    mockUseEnsAvatar.mockReturnValue({ data: null, loading: false });

    const { container } = render(<EnsAvatar name="nobody.eth" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders a 48px round decorative image when an avatar exists', () => {
    const src = 'https://example.test/avatar.png';
    mockUseEnsAvatar.mockReturnValue({ data: src, loading: false });

    render(<EnsAvatar name="vitalik.eth" />);

    const img = screen.getByTestId('ens-avatar');
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', src);
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('width', '48');
    expect(img).toHaveAttribute('height', '48');
  });

  it('hides itself when the avatar image fails to load', () => {
    mockUseEnsAvatar.mockReturnValue({ data: 'https://example.test/broken.png', loading: false });

    render(<EnsAvatar name="vitalik.eth" />);
    fireEvent.error(screen.getByTestId('ens-avatar'));

    expect(screen.queryByTestId('ens-avatar')).not.toBeInTheDocument();
  });

  it('shows an avatar that replaces a failed image URL', () => {
    mockUseEnsAvatar.mockReturnValue({ data: 'https://example.test/broken.png', loading: false });

    const { rerender } = render(<EnsAvatar name="vitalik.eth" />);
    fireEvent.error(screen.getByTestId('ens-avatar'));

    mockUseEnsAvatar.mockReturnValue({ data: 'https://example.test/good.png', loading: false });
    rerender(<EnsAvatar name="other.eth" />);

    expect(screen.getByTestId('ens-avatar')).toHaveAttribute(
      'src',
      'https://example.test/good.png',
    );
  });
});
