import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, createRoutes } from '@native-router/react';
import type { ReactNode } from 'react';
import '@testing-library/jest-dom/vitest';

import EventTable, { EventRow, type EventRowProps } from '@/components/events/EventTable';
import { spinnerBase } from '@/components/ui/Button';
import { get } from '@/util/http';

vi.mock('@/util/http', () => ({
  get: vi.fn(),
}));

const ADDRESS = '0x1234567890123456789012345678901234567890';

type FixtureRow = {
  blockNumber: number;
  blockTimestamp: string;
  transactionHash: `0x${string}`;
  eventName: string;
  isFinalized: boolean;
  logIndex: number;
  topic0: string;
  data: string;
};

const row = (blockNumber: number, eventName: string): FixtureRow => ({
  blockNumber,
  blockTimestamp: new Date(Date.UTC(2026, 0, blockNumber + 1)).toISOString(),
  transactionHash: `0x${blockNumber.toString(16).padStart(2, '0').repeat(32)}`,
  eventName,
  isFinalized: true,
  logIndex: 0,
  topic0: `0x${'dd'.repeat(32)}`,
  data: `0x${'ab'.repeat(32)}`,
});

const page = (events: FixtureRow[]) => ({
  events,
  total: events.length,
  page: 1,
  totalPages: 1,
});

const RouteStub = () => <span data-testid="route-stub" />;
const stubRoutes = createRoutes([
  { path: '/chain/:chainId/tx/:txHash', component: () => RouteStub },
  { path: '/signatures', component: () => RouteStub },
]);

const renderTable = (initialEvents?: FixtureRow[]) =>
  render(
    <MemoryRouter routes={stubRoutes}>
      <EventTable
        chainId={1}
        contractAddress={ADDRESS as `0x${string}`}
        initialEvents={initialEvents}
      />
    </MemoryRouter>,
  );

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

const flush = () => act(async () => Promise.resolve(new Promise(r => setTimeout(r, 0))));

describe('EventTable fetch lifecycle', () => {
  beforeEach(() => {
    vi.mocked(get).mockReset();
  });

  it('discards a slow earlier response that resolves after a newer one', async () => {
    const stale = page([row(1111, 'Stale')]);
    const staleDeferred = createDeferred<typeof stale>();
    vi.mocked(get)
      .mockResolvedValueOnce(page([row(100, 'Mounted')]))
      .mockImplementationOnce(() => staleDeferred.promise)
      .mockResolvedValueOnce(page([row(4242, 'Fresh')]));

    renderTable();
    expect(await screen.findByText('Mounted')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('columnheader', { name: /Block/ }));
    fireEvent.click(screen.getByRole('columnheader', { name: /Time/ }));

    expect(await screen.findByText('Fresh')).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(3);

    staleDeferred.resolve(stale);
    await flush();

    expect(screen.getByText('Fresh')).toBeInTheDocument();
    expect(screen.queryByText('Stale')).not.toBeInTheDocument();
  });

  it('fetches exactly once on mount when initialEvents pre-populate the table', async () => {
    vi.mocked(get).mockResolvedValue(page([row(200, 'Server')]));

    renderTable([row(100, 'Initial')]);

    expect(await screen.findByText('Server')).toBeInTheDocument();
    await flush();

    expect(get).toHaveBeenCalledTimes(1);
  });

  it('renders the loading pane on the shared border-spinner base (Button export)', async () => {
    const hold = createDeferred<ReturnType<typeof page>>();
    vi.mocked(get).mockImplementation(() => hold.promise);

    renderTable();

    const message = await screen.findByText('Loading events...');
    const spinner = message.previousElementSibling;
    expect(spinner?.tagName).toBe('DIV');
    expect((spinner?.getAttribute('class') ?? '').split(/\s+/)).toContain(spinnerBase);
  });

  it('re-renders only the toggled row on a raw-log disclosure toggle', async () => {
    vi.mocked(get).mockResolvedValue(
      page([row(1, 'One'), row(2, 'Two'), row(3, 'Three')]),
    );

    const rowType = EventRow as unknown as { type: (props: EventRowProps) => ReactNode };
    const originalType = rowType.type;
    const renderSpy = vi.spyOn(rowType, 'type').mockImplementation(props => originalType(props));

    try {
      renderTable();
      expect(await screen.findByText('Three')).toBeInTheDocument();
      expect(renderSpy).toHaveBeenCalledTimes(3);

      await userEvent.click(screen.getByRole('button', { name: /Raw log for block 1/ }));
      await waitFor(() =>
        expect(screen.getByTestId('raw-log-disclosure')).toBeInTheDocument(),
      );

      expect(renderSpy).toHaveBeenCalledTimes(4);
    } finally {
      renderSpy.mockRestore();
    }
  });
});
