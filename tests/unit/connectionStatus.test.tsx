import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ConnectionStatus } from '@/components/ServiceSetup/ConnectionStatus';

const discovery = vi.hoisted(() => ({
  status: 'found',
  serviceInfo: {
    host: '127.0.0.1',
    port: 8201,
    url: 'http://127.0.0.1:8201',
    version: '1.2.0',
  },
  isConnected: true,
  isScanning: false,
  disconnect: vi.fn(),
  reconnect: vi.fn(async () => null),
}));

vi.mock('@/hooks/ServiceDiscoveryContext', () => ({
  useServiceDiscovery: () => discovery,
}));

const badge = () => screen.getByRole('button', { name: 'Connected' });

const openPanel = () => {
  fireEvent.click(badge());
  return screen.getByText('http://127.0.0.1:8201');
};

describe('ConnectionStatus panel dismissal', () => {
  it('shows no panel until the badge is clicked', () => {
    render(<ConnectionStatus />);
    expect(screen.getByText('Connected')).toBeVisible();
    expect(screen.queryByText('URL')).not.toBeInTheDocument();
  });

  it('closes the expanded panel on mousedown outside (click blank)', () => {
    render(<ConnectionStatus />);
    openPanel();
    expect(screen.getByText('URL')).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('URL')).not.toBeInTheDocument();
  });

  it('keeps the panel open on mousedown inside it', () => {
    render(<ConnectionStatus />);
    openPanel();

    fireEvent.mouseDown(screen.getByText('URL'));
    expect(screen.getByText('URL')).toBeInTheDocument();
  });

  it('still toggles the panel via the badge while open', () => {
    render(<ConnectionStatus />);
    fireEvent.click(badge());
    expect(screen.getByText('URL')).toBeInTheDocument();

    fireEvent.mouseDown(badge());
    fireEvent.click(badge());
    expect(screen.queryByText('URL')).not.toBeInTheDocument();

    openPanel();
    expect(screen.getByText('URL')).toBeInTheDocument();
  });
});
