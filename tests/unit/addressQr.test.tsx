import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { getAddress } from 'viem';
import QRCode from 'qrcode';
import { toast } from 'haze-ui';
import { AddressQr } from '@/components/ui/AddressQr';

const LOWERCASE = '0x1234567890abcdef1234567890abcdef12345678';
const CHECKSUMMED = getAddress(LOWERCASE);

beforeEach(() => {
  Object.assign(navigator, {
    clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

const openModal = () => fireEvent.click(screen.getByTestId('address-qr-button'));

describe('AddressQr', () => {
  it('renders nothing for an address the explorer itself would reject', () => {
    const { container } = render(<AddressQr address="not-an-address" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('actually OPENS the dialog (data-state) and closes again — a plain-value open prop never re-opens haze-ui Dialogs', () => {
    render(<AddressQr address={LOWERCASE} />);
    const content = () => screen.queryByTestId('address-qr-payload');
    expect(content()).toBeNull();

    openModal();
    expect(content()).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('address-qr-copy'));
    expect(content()).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('dialog-close'));
    expect(content()).toBeNull();
  });

  it('encodes the checksummed address as a real, non-empty QR symbol', async () => {
    render(<AddressQr address={LOWERCASE} />);
    openModal();

    await waitFor(() => {
      expect(screen.getByTestId('address-qr-payload')).toHaveTextContent(CHECKSUMMED);
    });

    const svg = await waitFor(() => {
      const plate = screen.getByTestId('address-qr-plate');
      const el = plate.querySelector('svg');
      expect(el).not.toBeNull();
      return el as SVGSVGElement;
    });
    expect(svg.getAttribute('viewBox')).toMatch(/^0 0 \d+ \d+$/);
    const path = svg.querySelector('path[d]');
    expect(path).not.toBeNull();
    expect((path as SVGPathElement).getAttribute('d')?.length ?? 0).toBeGreaterThan(10);

    const qr = QRCode.create(CHECKSUMMED);
    expect(qr.modules.size).toBeGreaterThan(0);
    let dark = 0;
    for (const bit of qr.modules.data) {
      if (bit) dark += 1;
    }
    expect(dark).toBeGreaterThan(0);
  });

  it('plain hex payload — never an EIP-681 URI', async () => {
    render(<AddressQr address={LOWERCASE} />);
    openModal();
    await waitFor(() => {
      const payload = screen.getByTestId('address-qr-payload').textContent ?? '';
      expect(payload).toBe(CHECKSUMMED);
      expect(payload).not.toContain('ethereum:');
    });
  });

  it('shows the dialog title and the copy-address fallback', async () => {
    render(<AddressQr address={LOWERCASE} />);
    openModal();
    expect(await screen.findByText('Scan to open in a wallet')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('address-qr-copy'));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(CHECKSUMMED);
    });
    expect(toast.info).toHaveBeenCalledWith('Address copied to clipboard!', { duration: 2000 });
    expect(toast).not.toHaveBeenCalledWith(
      'Copied to clipboard!',
      expect.objectContaining({ variant: 'success' }),
    );
  });

  it('says so honestly when the encoder fails (copy stays available)', async () => {
    vi.spyOn(QRCode, 'toString').mockRejectedValueOnce(new Error('encode failed'));
    render(<AddressQr address={LOWERCASE} />);
    openModal();
    const error = await screen.findByTestId('address-qr-error');
    expect(error).toHaveTextContent('could not be generated');
    expect(screen.getByTestId('address-qr-copy')).toBeInTheDocument();
    expect(screen.queryByTestId('address-qr-plate')?.querySelector('svg')).toBeNull();
  });

  it('says so honestly when the lazy qrcode chunk fails to LOAD', async () => {
    vi.resetModules();
    vi.doMock('qrcode', () => {
      throw new Error('chunk load failed');
    });
    try {
      const { AddressQr: LazyAddressQr } = await import('@/components/ui/AddressQr');
      render(<LazyAddressQr address={LOWERCASE} />);
      openModal();
      const error = await screen.findByTestId('address-qr-error');
      expect(error).toHaveTextContent('could not be generated');
      expect(screen.getByTestId('address-qr-copy')).toBeInTheDocument();
      expect(screen.queryByTestId('address-qr-plate')?.querySelector('svg')).toBeNull();
    } finally {
      vi.doUnmock('qrcode');
      vi.resetModules();
    }
  });
});
