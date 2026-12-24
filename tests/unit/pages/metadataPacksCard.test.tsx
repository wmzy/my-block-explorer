import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { MetadataPacksCard } from '@/views/OpsMetadataPacksCard';
import type {
  LabelsImportResponse,
  MetadataPackInstallResponse,
  MetadataPackStatus,
  MetadataPacksResponse,
} from '@/types/metadata';
import { ApiError } from '@/util/apiError';
import { useMetadataPacks } from '@/services/metadataPacks';
import { downloadLabelsCsv, importLabelsCsv } from '@/services/labels';

vi.mock('@/services/metadataPacks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/metadataPacks')>();
  return {
    ...actual,
    useMetadataPacks: vi.fn(),
    installMetadataPack: vi.fn(),
    removeMetadataPack: vi.fn(),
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

const mockUseMetadataPacks = vi.mocked(useMetadataPacks);
const mockDownloadLabelsCsv = vi.mocked(downloadLabelsCsv);
const mockImportLabelsCsv = vi.mocked(importLabelsCsv);

const refetch = vi.fn();

const PACK_INSTALLED: MetadataPackStatus = {
  id: 'token-logos',
  name: 'Token logos',
  description: 'Token icons served from the backend, keyed by chain and address.',
  source: 'Trust Wallet assets',
  sourceUrl: 'https://github.com/trustwallet/assets',
  license: 'MIT',
  licenseUrl: 'https://github.com/trustwallet/assets/blob/master/LICENSE',
  notes: 'Logos are matched case-insensitively; missing images are simply hidden.',
  datasets: [
    { label: 'ethereum tokenlist.json', chainId: 1, url: 'https://example.test/eth.json' },
    { label: 'polygon tokenlist.json', chainId: 137, url: 'https://example.test/poly.json' },
  ],
  installed: true,
  installedAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-20T09:00:00.000Z',
  itemCount: 1234,
  inCatalog: true,
};

const PACK_AVAILABLE: MetadataPackStatus = {
  id: 'public-labels',
  name: 'Public labels',
  description: 'Well-known exchange, bridge and project labels.',
  source: 'Public labels registry',
  sourceUrl: 'https://example.test/labels',
  license: 'CC0-1.0',
  notes: 'Imported rows are provenance-tagged as public pack until you edit them.',
  datasets: [{ label: 'ethereum labels.csv', chainId: 1, url: 'https://example.test/labels.csv' }],
  installed: false,
  installedAt: null,
  updatedAt: null,
  itemCount: null,
  inCatalog: true,
};

const packsResponse = (...packs: MetadataPackStatus[]): MetadataPacksResponse => ({ packs });

const query = (
  overrides: Partial<ReturnType<typeof useMetadataPacks>> & {
    data?: MetadataPacksResponse;
  } = {},
) => ({
  data: packsResponse(PACK_INSTALLED, PACK_AVAILABLE),
  loading: false,
  error: undefined,
  fetching: false,
  refetch,
  ...overrides,
});

const INSTALL_RESULT: MetadataPackInstallResponse = {
  pack: {
    ...PACK_AVAILABLE,
    installed: true,
    itemCount: 42,
    updatedAt: '2026-12-24T10:00:00.000Z',
  },
  accepted: 42,
  skipped: 3,
  datasets: [{ label: 'ethereum labels.csv', accepted: 42, skipped: 3 }],
  durationMs: 1200,
};

const renderCard = () => render(<MetadataPacksCard />);

const rowFor = (name: string): HTMLElement => {
  const heading = screen.getByText(name);
  const row = heading.closest('[data-testid="ops-pack-row"]');
  if (row === null) throw new Error(`pack row for ${name} not found`);
  return row as HTMLElement;
};

describe('MetadataPacksCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseMetadataPacks.mockReturnValue(query() as unknown as ReturnType<typeof useMetadataPacks>);
  });

  it('renders each pack with provenance links, datasets, notes, status and item count', () => {
    renderCard();

    expect(screen.getByTestId('ops-metadata-packs-card')).toBeInTheDocument();
    const rows = screen.getAllByTestId('ops-pack-row');
    expect(rows).toHaveLength(2);

    const installed = rowFor('Token logos');
    expect(within(installed).getByText(PACK_INSTALLED.description)).toBeInTheDocument();
    const sourceLink = within(installed).getByRole('link', { name: 'Trust Wallet assets' });
    expect(sourceLink).toHaveAttribute('href', PACK_INSTALLED.sourceUrl);
    expect(sourceLink).toHaveAttribute('target', '_blank');
    expect(sourceLink).toHaveAttribute('rel', 'noreferrer');
    const licenseLink = within(installed).getByRole('link', { name: 'MIT' });
    expect(licenseLink).toHaveAttribute('href', PACK_INSTALLED.licenseUrl);
    expect(within(installed).getByText('2 datasets · chain 1, 137')).toBeInTheDocument();
    expect(within(installed).getByText(PACK_INSTALLED.notes)).toBeInTheDocument();
    expect(within(installed).getByTestId('ops-pack-status').textContent).toMatch(
      /^Installed · 1,234 items · updated /,
    );
    expect(within(installed).getByTestId('ops-pack-install')).toHaveTextContent('Reinstall');
    expect(within(installed).getByTestId('ops-pack-remove')).toBeInTheDocument();

    const available = rowFor('Public labels');
    expect(within(available).getByTestId('ops-pack-status')).toHaveTextContent('Not installed');
    expect(within(available).getByTestId('ops-pack-install')).toHaveTextContent('Install');
    expect(within(available).queryByTestId('ops-pack-remove')).not.toBeInTheDocument();
    // No licenseUrl → plain text, not a link.
    expect(within(available).getByText('CC0-1.0')).toBeInTheDocument();
    expect(within(available).getByText('1 dataset · chain 1')).toBeInTheDocument();
  });

  it('installs a pack, shows accepted/skipped totals and dataset breakdown, and refetches', async () => {
    const { installMetadataPack } = await import('@/services/metadataPacks');
    vi.mocked(installMetadataPack).mockResolvedValue(INSTALL_RESULT);
    renderCard();

    fireEvent.click(within(rowFor('Public labels')).getByTestId('ops-pack-install'));

    const row = rowFor('Public labels');
    expect(await within(row).findByTestId('ops-pack-note')).toHaveTextContent(
      'Installed Public labels — 42 items accepted, 3 skipped (1,200 ms).',
    );
    expect(within(row).getByTestId('ops-pack-note')).toHaveTextContent(
      'ethereum labels.csv: 42 accepted, 3 skipped',
    );
    expect(installMetadataPack).toHaveBeenCalledWith('public-labels');
    await waitFor(() => expect(refetch).toHaveBeenCalled());
  });

  it('shows a busy state on the installing row and disables other pack actions while in flight', async () => {
    const { installMetadataPack } = await import('@/services/metadataPacks');
    let resolveInstall: (value: MetadataPackInstallResponse) => void = () => {};
    vi.mocked(installMetadataPack).mockImplementation(
      () =>
        new Promise<MetadataPackInstallResponse>(resolve => {
          resolveInstall = resolve;
        }),
    );
    renderCard();

    fireEvent.click(within(rowFor('Public labels')).getByTestId('ops-pack-install'));

    await waitFor(() =>
      expect(within(rowFor('Token logos')).getByTestId('ops-pack-install')).toBeDisabled(),
    );
    expect(within(rowFor('Token logos')).getByTestId('ops-pack-remove')).toBeDisabled();
    expect(screen.getByTestId('labels-csv-export')).toBeDisabled();

    resolveInstall(INSTALL_RESULT);
    expect(await screen.findByTestId('ops-pack-note')).toHaveTextContent('Installed Public labels');
  });

  it('maps a 403 install failure to the admin-token guidance', async () => {
    const { installMetadataPack } = await import('@/services/metadataPacks');
    vi.mocked(installMetadataPack).mockRejectedValue(new ApiError('Admin token required', 403));
    renderCard();

    fireEvent.click(within(rowFor('Public labels')).getByTestId('ops-pack-install'));

    const error = await within(rowFor('Public labels')).findByTestId('ops-pack-error');
    expect(error).toHaveAttribute('role', 'alert');
    expect(error).toHaveTextContent('Set the admin token in ⚙ RPC settings to install packs');
    expect(refetch).not.toHaveBeenCalled();
  });

  it('maps a 429 install failure to the retry-after wait', async () => {
    const { installMetadataPack } = await import('@/services/metadataPacks');
    vi.mocked(installMetadataPack).mockRejectedValue(
      new ApiError('Rate limit exceeded, retry after 17s', 429),
    );
    renderCard();

    fireEvent.click(within(rowFor('Public labels')).getByTestId('ops-pack-install'));

    expect(await within(rowFor('Public labels')).findByTestId('ops-pack-error')).toHaveTextContent(
      'Too many requests — retry after 17s.',
    );
  });

  it('maps unreachable and other install failures to readable alerts', async () => {
    const { installMetadataPack } = await import('@/services/metadataPacks');
    vi.mocked(installMetadataPack).mockRejectedValueOnce(
      new ApiError('Backend not connected — indexed data unavailable', 0),
    );
    renderCard();

    fireEvent.click(within(rowFor('Public labels')).getByTestId('ops-pack-install'));
    expect(await within(rowFor('Public labels')).findByTestId('ops-pack-error')).toHaveTextContent(
      'The backend is unreachable — check that it is running and connected.',
    );

    vi.mocked(installMetadataPack).mockRejectedValueOnce(
      new ApiError('Could not download pack: HTTP 503', 502),
    );
    fireEvent.click(within(rowFor('Public labels')).getByTestId('ops-pack-install'));
    await waitFor(() =>
      expect(within(rowFor('Public labels')).getByTestId('ops-pack-error')).toHaveTextContent(
        'Could not download pack: HTTP 503',
      ),
    );
  });

  it('removes an installed pack, shows a note and refetches', async () => {
    const { removeMetadataPack } = await import('@/services/metadataPacks');
    vi.mocked(removeMetadataPack).mockResolvedValue();
    renderCard();

    fireEvent.click(within(rowFor('Token logos')).getByTestId('ops-pack-remove'));

    expect(await within(rowFor('Token logos')).findByTestId('ops-pack-note')).toHaveTextContent(
      'Removed Token logos',
    );
    expect(removeMetadataPack).toHaveBeenCalledWith('token-logos');
    await waitFor(() => expect(refetch).toHaveBeenCalled());
  });

  it('maps a remove failure to the error alert', async () => {
    const { removeMetadataPack } = await import('@/services/metadataPacks');
    vi.mocked(removeMetadataPack).mockRejectedValue(
      new ApiError('Pack is not installed', 404, 'pack_not_installed'),
    );
    renderCard();

    fireEvent.click(within(rowFor('Token logos')).getByTestId('ops-pack-remove'));

    expect(await within(rowFor('Token logos')).findByTestId('ops-pack-error')).toHaveTextContent(
      'Pack is not installed',
    );
    expect(refetch).not.toHaveBeenCalled();
  });

  it('hides Install and keeps Remove for a pack that left the catalog', () => {
    mockUseMetadataPacks.mockReturnValue(
      query({
        data: packsResponse({ ...PACK_INSTALLED, inCatalog: false }),
      }) as unknown as ReturnType<typeof useMetadataPacks>,
    );
    renderCard();

    const row = rowFor('Token logos');
    expect(within(row).queryByTestId('ops-pack-install')).not.toBeInTheDocument();
    expect(within(row).getByTestId('ops-pack-remove')).toBeInTheDocument();
    expect(within(row).getByTestId('ops-pack-status')).toHaveTextContent(
      'no longer in the catalog',
    );
  });

  it('shows an unavailable alert with Retry packs when the list query fails', () => {
    mockUseMetadataPacks.mockReturnValue(
      query({
        data: undefined,
        error: new ApiError('Backend not connected — indexed data unavailable', 0),
      }) as unknown as ReturnType<typeof useMetadataPacks>,
    );
    renderCard();

    const unavailable = screen.getByTestId('ops-packs-unavailable');
    expect(unavailable).toHaveAttribute('role', 'alert');
    expect(unavailable).toHaveTextContent('Metadata packs unavailable');
    fireEvent.click(within(unavailable).getByRole('button', { name: 'Retry packs' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('ops-pack-row')).not.toBeInTheDocument();
  });

  it('shows a loading note while the list query has not settled', () => {
    mockUseMetadataPacks.mockReturnValue(
      query({ data: undefined, loading: true }) as unknown as ReturnType<typeof useMetadataPacks>,
    );
    renderCard();

    expect(screen.getByText('Loading metadata packs…')).toBeInTheDocument();
    expect(screen.queryByTestId('ops-packs-unavailable')).not.toBeInTheDocument();
  });

  describe('Labels CSV', () => {
    it('exports labels as CSV and confirms in a note', async () => {
      mockDownloadLabelsCsv.mockResolvedValue();
      renderCard();

      fireEvent.click(screen.getByTestId('labels-csv-export'));

      expect(await screen.findByTestId('labels-csv-note')).toHaveTextContent(
        'Labels CSV downloaded.',
      );
      expect(mockDownloadLabelsCsv).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('labels-csv-error')).not.toBeInTheDocument();
    });

    it('maps export failures: 403 to admin token guidance, 429 to the retry wait', async () => {
      mockDownloadLabelsCsv.mockRejectedValueOnce(new ApiError('Admin token required', 403));
      renderCard();

      fireEvent.click(screen.getByTestId('labels-csv-export'));
      expect(await screen.findByTestId('labels-csv-error')).toHaveTextContent(
        'Set the admin token in ⚙ RPC settings to export labels',
      );

      mockDownloadLabelsCsv.mockRejectedValueOnce(
        new ApiError('Rate limit exceeded, retry after 5s', 429),
      );
      fireEvent.click(screen.getByTestId('labels-csv-export'));
      await waitFor(() =>
        expect(screen.getByTestId('labels-csv-error')).toHaveTextContent(
          'Too many requests — retry after 5s.',
        ),
      );
      expect(screen.queryByTestId('labels-csv-note')).not.toBeInTheDocument();
    });

    it('imports CSV text through the file input and lists the first invalid rows', async () => {
      const response: LabelsImportResponse = {
        imported: 12,
        invalid: 5,
        invalidRows: [
          { line: 2, reason: 'address is not 0x-prefixed' },
          { line: 5, reason: 'chainId is not a positive integer' },
          { line: 7, reason: 'label exceeds 64 characters' },
          { line: 9, reason: 'missing address' },
          { line: 11, reason: 'duplicate row' },
        ],
      };
      mockImportLabelsCsv.mockResolvedValue(response);
      renderCard();

      const input = screen.getByTestId('labels-csv-import');
      const csv = 'chainId,address,label\n1,0xabc,Treasury\n';
      const file = new File([csv], 'labels.csv', { type: 'text/csv' });
      fireEvent.change(input, { target: { files: [file] } });

      const note = await screen.findByTestId('labels-csv-note');
      expect(note).toHaveTextContent('Imported 12 label(s) — 5 invalid row(s) skipped');
      expect(note).toHaveTextContent('line 2: address is not 0x-prefixed');
      expect(note).toHaveTextContent('line 5: chainId is not a positive integer');
      expect(note).toHaveTextContent('line 7: label exceeds 64 characters');
      expect(note).not.toHaveTextContent('line 9: missing address');
      expect(note).toHaveTextContent('…and 2 more invalid rows');
      await waitFor(() => expect(mockImportLabelsCsv).toHaveBeenCalledWith(csv));
    });

    it('shows an import note without details when every row was valid', async () => {
      mockImportLabelsCsv.mockResolvedValue({ imported: 3, invalid: 0, invalidRows: [] });
      renderCard();

      const input = screen.getByTestId('labels-csv-import');
      fireEvent.change(input, {
        target: {
          files: [new File(['chainId,address\n1,0xabc\n'], 'ok.csv', { type: 'text/csv' })],
        },
      });

      const note = await screen.findByTestId('labels-csv-note');
      expect(note).toHaveTextContent('Imported 3 label(s) — 0 invalid row(s) skipped');
      expect(within(note).queryByRole('listitem')).not.toBeInTheDocument();
    });

    it('surfaces an import error (invalid_csv) in the labels CSV alert', async () => {
      mockImportLabelsCsv.mockRejectedValue(
        new ApiError('CSV header must include chainId and address', 400, 'invalid_csv'),
      );
      renderCard();

      const input = screen.getByTestId('labels-csv-import');
      fireEvent.change(input, {
        target: { files: [new File(['bad'], 'bad.csv', { type: 'text/csv' })] },
      });

      const error = await screen.findByTestId('labels-csv-error');
      expect(error).toHaveAttribute('role', 'alert');
      expect(error).toHaveTextContent('CSV header must include chainId and address');
      expect(screen.queryByTestId('labels-csv-note')).not.toBeInTheDocument();
    });

    it('is usable with zero config — the buttons are not gated on a stored admin token', () => {
      renderCard();

      expect(screen.getByTestId('labels-csv-export')).toBeEnabled();
      expect(screen.getByTestId('labels-csv-import-button')).toBeEnabled();
      expect(screen.getByTestId('labels-csv-import')).toHaveAttribute('type', 'file');
    });
  });
});
