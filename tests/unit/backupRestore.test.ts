import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError } from '@/util/apiError';
import type { RestorePlan } from '@/util/localBackup';

const { mockGet, mockSaveAddressLabel, mockAddCustomChain, mockSaveRpcConfig } = vi.hoisted(
  () => ({
    mockGet: vi.fn(),
    mockSaveAddressLabel: vi.fn(),
    mockAddCustomChain: vi.fn(),
    mockSaveRpcConfig: vi.fn(),
  }),
);

vi.mock('@/util/http', async importOriginal => {
  const actual = await importOriginal<typeof import('@/util/http')>();
  return {
    ...actual,
    get: mockGet,
    isBackendUnreachable: (e: unknown): boolean => e instanceof ApiError && e.status === 0,
  };
});

vi.mock('@/services/labels', () => ({
  saveAddressLabel: mockSaveAddressLabel,
}));

vi.mock('@/services/customChains', () => ({
  addCustomChain: mockAddCustomChain,
}));

vi.mock('@/util/rpcConfigService', () => ({
  saveRpcConfig: mockSaveRpcConfig,
}));

import { collectBackupParts, executeRestore } from '@/services/backupRestore';
import { LOCALE_STORAGE_KEY } from '@/util/storageKeys';
import { getLocale, setLocale } from '@/i18n/locale';

beforeEach(() => {
  mockGet.mockReset();
  mockSaveAddressLabel.mockReset();
  mockAddCustomChain.mockReset();
  localStorage.clear();
});

describe('collectBackupParts — honest degradation', () => {
  it('exports the browser-local parts with the unreachable note when the backend is down', async () => {
    localStorage.setItem(
      'be:watchlist',
      JSON.stringify(['0x1234567890abcdef1234567890abcdef12345678']),
    );
    localStorage.setItem('be:theme', 'dark');
    localStorage.setItem('be:ipfsGateway', 'https://pin.mydomain.dev');
    localStorage.setItem('custom-abi:1:0x1234567890abcdef1234567890abcdef12345678', '[]');
    const noteKey = 'be:privateNote:137:0xabcdef0123456789012345678901234567890123';
    localStorage.setItem(noteKey, 'polygon hot wallet');
    mockGet.mockRejectedValue(new ApiError('Network error', 0));

    const parts = await collectBackupParts();

    expect(parts.labels).toEqual([]);
    expect(parts.customChains).toEqual([]);
    expect(parts.rpcConfigs).toEqual([]);
    expect(parts.notes).toEqual([
      'server data skipped — backend unreachable',
      '1 legacy browser watchlist entry not exported — watching is server-backed now; re-add them in the Watchlist panel',
      '1 legacy browser-only note not exported — notes now live in address annotations; move them from each Address page (old backups still restore note rows as annotations)',
    ]);
    expect(parts.browser).toEqual({
      watchlist: null,
      theme: 'dark',
      locale: null,
      ipfsGateway: 'https://pin.mydomain.dev',
      customAbis: [{ key: 'custom-abi:1:0x1234567890abcdef1234567890abcdef12345678', abi: '[]' }],
      privateNotes: [],
    });
  });

  it('exports an explicit locale choice and keeps it null when never picked', async () => {
    mockGet.mockRejectedValue(new ApiError('Network error', 0));

    const withoutChoice = await collectBackupParts();
    expect(withoutChoice.browser.locale).toBeNull();

    localStorage.setItem(LOCALE_STORAGE_KEY, 'zh-CN');
    const withChoice = await collectBackupParts();
    expect(withChoice.browser.locale).toBe('zh-CN');
  });

  it('attributes a 403 label read to the admin gate', async () => {
    mockGet.mockRejectedValueOnce(new ApiError('Invalid admin token.', 403));
    mockGet.mockResolvedValueOnce({ chains: [] });
    mockGet.mockResolvedValueOnce({ configs: [] });

    const parts = await collectBackupParts();

    expect(parts.labels).toEqual([]);
    expect(parts.customChains).toEqual([]);
    expect(parts.rpcConfigs).toEqual([]);
    expect(parts.notes).toEqual([
      'labels skipped — admin token required (save it under "Admin token", then retry the export)',
    ]);
  });

  it('excludes public-pack labels from backups and explains why in the notes', async () => {
    mockGet.mockResolvedValueOnce({
      labels: [
        {
          chainId: 1,
          address: '0x1234567890abcdef1234567890abcdef12345678',
          label: 'Mine',
          note: null,
          source: 'user',
          updatedAt: '2026-12-24T10:30:00.000Z',
        },
        {
          chainId: 1,
          address: '0x0000000000001ff3684f28c67538d4d072c22734',
          label: '0x: Allowance Holder',
          note: 'eth-labels category: 0x-protocol',
          source: 'pack',
          updatedAt: '2026-12-24T10:31:00.000Z',
        },
      ],
    });
    mockGet.mockResolvedValueOnce({ chains: [] });
    mockGet.mockResolvedValueOnce({ configs: [] });

    const parts = await collectBackupParts();

    expect(parts.labels).toHaveLength(1);
    expect(parts.labels[0]?.label).toBe('Mine');
    expect(parts.notes).toEqual([
      '1 public-pack label(s) skipped — reinstall the metadata pack on the Ops page instead',
    ]);
  });

  it('never writes a redacted RPC URL into a backup', async () => {
    mockGet.mockResolvedValueOnce({
      labels: [
        {
          chainId: 1,
          address: '0x1234567890abcdef1234567890abcdef12345678',
          label: 'L',
          note: null,
          source: 'user',
          updatedAt: '2026-09-24T10:30:00.000Z',
        },
      ],
    });
    mockGet.mockResolvedValueOnce({
      chains: [
        {
          chainId: 31337,
          name: 'Anvil',
          symbol: 'ETH',
          decimals: 18,
          rpcUrl: 'http://127.0.0.1:8545',
          urlRedacted: false,
        },
        {
          chainId: 9999,
          name: 'Secret',
          symbol: 'X',
          decimals: 18,
          rpcUrl: 'https://provider.example',
          urlRedacted: true,
        },
      ],
    });
    mockGet.mockResolvedValueOnce({ configs: [] });

    const parts = await collectBackupParts();

    expect(parts.labels).toHaveLength(1);
    expect(parts.customChains).toEqual([
      {
        chainId: 31337,
        name: 'Anvil',
        symbol: 'ETH',
        decimals: 18,
        rpcUrl: 'http://127.0.0.1:8545',
      },
    ]);
    expect(parts.notes).toEqual([
      '1 custom chain(s) skipped — RPC URL redacted for this browser (open the explorer via localhost or a trusted origin to include them)',
    ]);
  });

  it('exports RPC endpoint overrides and never a redacted URL', async () => {
    mockGet.mockResolvedValueOnce({ labels: [] });
    mockGet.mockResolvedValueOnce({ chains: [] });
    mockGet.mockResolvedValueOnce({
      configs: [
        {
          chainId: 1,
          name: 'Ethereum',
          url: 'https://eth.example/v1/SECRET',
          supportsHistory: true,
          maxEventRange: 10_000,
          urlRedacted: false,
        },
        {
          chainId: 137,
          name: 'Polygon',
          url: 'https://poly.example/v1/SECRET',
          supportsHistory: null,
          maxEventRange: null,
          urlRedacted: true,
        },
      ],
    });

    const parts = await collectBackupParts();

    expect(parts.rpcConfigs).toEqual([
      {
        chainId: 1,
        name: 'Ethereum',
        url: 'https://eth.example/v1/SECRET',
        supportsHistory: true,
        maxEventRange: 10_000,
      },
    ]);
    expect(parts.notes).toEqual([
      '1 RPC endpoint override(s) skipped — RPC URL redacted for this browser (open the explorer via localhost or a trusted origin to include them)',
    ]);
  });
});

describe('executeRestore — per-item reporting', () => {
  it('writes localStorage, continues past a label 403 (one admin line), and registers chains', async () => {
    mockSaveAddressLabel
      .mockResolvedValueOnce({
        label: 'A',
        note: null,
        source: 'user',
        chainId: 1,
        address: '0xabc',
      })
      .mockRejectedValueOnce(new ApiError('Invalid admin token.', 403));
    mockAddCustomChain.mockResolvedValue({
      chainId: 31337,
      name: 'Anvil',
      symbol: 'ETH',
      decimals: 18,
      rpcUrl: 'http://127.0.0.1:8545',
    });

    const plan: RestorePlan = {
      storageWrites: [
        { key: 'be:theme', value: 'dark', overwrites: false },
        {
          key: 'custom-abi:1:0x1234567890abcdef1234567890abcdef12345678',
          value: '[]',
          overwrites: true,
        },
      ],
      labelPuts: [
        {
          chainId: 1,
          address: '0x1234567890abcdef1234567890abcdef12345678',
          label: 'A',
          note: null,
        },
        {
          chainId: 137,
          address: '0xabcdef0123456789012345678901234567890123',
          label: 'B',
          note: 'x',
        },
      ],
      chainPosts: [
        {
          chainId: 31337,
          input: { rpcUrl: 'http://127.0.0.1:8545', name: 'Anvil', symbol: 'ETH', decimals: 18 },
        },
      ],
      rpcConfigPosts: [],
      legacyWatchlistSkipped: 0,
    };

    const report = await executeRestore(plan);

    expect(localStorage.getItem('be:theme')).toBe('dark');
    expect(localStorage.getItem('custom-abi:1:0x1234567890abcdef1234567890abcdef12345678')).toBe(
      '[]',
    );
    expect(report.storage).toEqual({ written: 2, failures: [] });
    expect(report.labels).toEqual({
      attempted: 2,
      restored: 1,
      adminDenied: true,
      failures: [],
    });
    expect(report.chains).toEqual({
      attempted: 1,
      registered: 1,
      adminDenied: false,
      failures: [],
    });
  });

  it('reports a failing chain probe individually without blocking the rest', async () => {
    mockAddCustomChain
      .mockRejectedValueOnce(new ApiError('The RPC endpoint could not be reached.', 502))
      .mockResolvedValueOnce({
        chainId: 1,
        name: 'Ok',
        symbol: 'T',
        decimals: 18,
        rpcUrl: 'https://ok',
      });

    const report = await executeRestore({
      storageWrites: [],
      labelPuts: [],
      chainPosts: [
        { chainId: 111, input: { rpcUrl: 'https://dead', name: 'Dead' } },
        { chainId: 222, input: { rpcUrl: 'https://ok', name: 'Ok' } },
      ],
      rpcConfigPosts: [],
      legacyWatchlistSkipped: 0,
    });

    expect(report.chains.registered).toBe(1);
    expect(report.chains.failures).toEqual([
      { name: 'Dead', message: 'The RPC endpoint could not be reached.' },
    ]);
  });

  it('restores RPC endpoints and reports admin denial / per-item failures', async () => {
    mockSaveRpcConfig
      .mockRejectedValueOnce(new ApiError('Invalid admin token.', 403))
      .mockRejectedValueOnce(new ApiError('URL rejected', 400));

    const report = await executeRestore({
      storageWrites: [],
      labelPuts: [],
      chainPosts: [],
      rpcConfigPosts: [
        { input: { chainId: 1, name: 'A', url: 'https://a.example' } },
        { input: { chainId: 137, name: 'B', url: 'https://b.example' } },
      ],
      legacyWatchlistSkipped: 0,
    });

    expect(report.rpcConfigs).toEqual({
      attempted: 2,
      restored: 0,
      adminDenied: true,
      failures: [{ name: 'B (chain 137)', message: 'URL rejected' }],
    });
  });

  it('applies a restored locale choice immediately instead of waiting for a reload', async () => {
    expect(getLocale()).toBe('en');

    const report = await executeRestore({
      storageWrites: [{ key: LOCALE_STORAGE_KEY, value: 'zh-CN', overwrites: false }],
      labelPuts: [],
      chainPosts: [],
      rpcConfigPosts: [],
      legacyWatchlistSkipped: 0,
    });

    expect(report.storage.written).toBe(1);
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh-CN');
    expect(getLocale()).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');

    setLocale('en');
  });
});
