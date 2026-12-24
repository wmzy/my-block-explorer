import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import './helpers/topNavigationMock';
import './helpers/mainnetChainsMock';
import './helpers/badgeVariantMock';
import { renderAtRoutes } from './helpers/renderAtRoutes';
import { getAddress } from 'viem';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import '@testing-library/jest-dom/vitest';
import TokenPage from '@/views/Token';
import { getApiBase } from '@/util/apiBase';
import { resetPricesForTests } from '@/services/prices';
import type { TokenOverviewReads } from '@/services/tokenMetadata';
import type { TokenTransfer, TokenTransferPage } from '@/services/tokenTransfers';

type TokenPageMocks = {
  testAddress: string;
  alice: string;
  bob: string;
  carol: string;
  zero: string;
  transfers: TokenTransfer[];
  scanPage: TokenTransferPage;
  contractCode: string | undefined;
  contractCodeLoading: boolean;
  contractCodeError: Error | undefined;
  reads: TokenOverviewReads | undefined;
  settled: boolean;
  detection: 'token' | 'plain-contract' | 'none';
  transfersData: TokenTransferPage | undefined;
  transfersLoading: boolean;
  transfersError: Error | undefined;
  sourceEnvelope: Record<string, unknown> | undefined;
  calls: unknown[][];
};

const mocks = vi.hoisted<TokenPageMocks>(() => {
  const testAddress = `0x${'a1'.repeat(20)}`;
  const alice = '0x1111111111111111111111111111111111111111';
  const bob = '0x2222222222222222222222222222222222222222';
  const carol = '0x3333333333333333333333333333333333333333';
  const zero = '0x0000000000000000000000000000000000000000';
  const transferRow = (fields: Partial<TokenTransfer>): TokenTransfer => ({
    txHash: `0x${'00'.repeat(32)}`,
    blockNumber: 18_000_000,
    logIndex: 0,
    token: testAddress,
    standard: 'erc20-or-erc721',
    from: alice,
    to: bob,
    value: '1',
    direction: 'none',
    ...fields,
  });
  const transfers: TokenTransfer[] = [
    transferRow({ from: zero, to: alice, value: '1000000000000000000000' }),
    transferRow({ from: alice, to: bob, value: '400000000000000000000' }),
    transferRow({ from: alice, to: carol, value: '50000000000000000000' }),
    transferRow({ from: bob, to: zero, value: '100000000000000000000' }),
  ];
  const scanPage: TokenTransferPage = {
    transfers,
    nextCursor: null,
    coverage: 'complete',
    windowBlocks: 100_000,
    mode: 'token',
  };
  return {
    testAddress,
    alice,
    bob,
    carol,
    zero,
    transfers,
    scanPage,
    contractCode: '0x608060405234801561000f57600080fd5b50',
    contractCodeLoading: false,
    contractCodeError: undefined,
    reads: {
      name: 'Mock Token',
      symbol: 'MCK',
      decimals: 18,
      totalSupply: 1_234_500_000_000_000_000_000_000n,
    },
    settled: true,
    detection: 'token',
    transfersData: scanPage,
    transfersLoading: false,
    transfersError: undefined,
    sourceEnvelope: {
      found: true,
      contractSource: { verificationStatus: 'unverified', abi: '[]' },
    },
    calls: [],
  };
});

vi.mock('@/services/addressRealTime', () => ({
  useContractCode: () => ({
    data: mocks.contractCode,
    loading: mocks.contractCodeLoading,
    fetching: false,
    error: mocks.contractCodeError,
  }),
}));

vi.mock('@/services/tokenMetadata', () => ({
  useTokenOverviewProbe: (_chainId: number, _token: string, enabled: boolean) =>
    enabled ? { reads: mocks.reads, settled: mocks.settled } : { reads: undefined, settled: false },
  useTokenOverview: (_chainId: number, _token: string, enabled: boolean) => {
    if (!enabled || mocks.detection === 'none') return undefined;
    if (mocks.detection === 'token') return mocks.reads;
    return { name: null, symbol: null, decimals: null, totalSupply: null };
  },
}));

vi.mock('@/services/tokenTransfers', () => ({
  useTokenTransfers: (...args: unknown[]) => {
    mocks.calls.push(args);
    return {
      data: mocks.transfersData,
      loading: mocks.transfersLoading,
      fetching: false,
      error: mocks.transfersError,
      refetch: () => undefined,
    };
  },
  requestTokenTransfersRefresh: () => undefined,
}));

vi.mock('@/services/contracts', () => ({
  useContractSource: () => ({
    data: mocks.sourceEnvelope,
    loading: false,
    fetching: false,
    error: undefined,
    refetch: () => undefined,
  }),
}));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(async () => ({
    readContract: async (call: { functionName: string }) => {
      if (call.functionName === 'symbol') return 'MCK';
      return 18;
    },
  })),
}));

const { mockUseMetadataPacks } = vi.hoisted(() => ({ mockUseMetadataPacks: vi.fn() }));

vi.mock('@/services/metadataPacks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/metadataPacks')>();
  return {
    ...actual,
    useMetadataPacks: (...args: unknown[]) => mockUseMetadataPacks(...args),
  };
});

const tokenLogoPack = (installed: boolean) => ({
  data: {
    packs: [
      {
        id: 'token-logos',
        name: 'Token logos',
        description: 'Token icons',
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
  },
  loading: false,
  error: undefined,
});

const renderPage = (path = `/chain/1/token/${mocks.testAddress}`) =>
  renderAtRoutes(path, [
    { path: '/chain/:chainId/token/:address', component: () => Promise.resolve(TokenPage) },
  ]);

const formatAddr = (a: string) => `${a.slice(0, 8)}...${a.slice(-6)}`;

const RISK_CAVEAT =
  'Static scan of the verified ABI — function presence, not an audit; presence ≠ reachable.';

const abiEntry = (
  name: string,
  inputs: string[],
  stateMutability: 'view' | 'nonpayable' = 'nonpayable',
) => ({
  type: 'function',
  name,
  inputs: inputs.map(t => ({ name: '', type: t })),
  outputs: [],
  stateMutability,
});

const MINTABLE_PAUSABLE_ABI = JSON.stringify([
  abiEntry('name', [], 'view'),
  abiEntry('transfer', ['address', 'uint256']),
  abiEntry('mint', ['address', 'uint256']),
  abiEntry('pause', []),
  abiEntry('unpause', []),
]);

const STANDARD_ERC20_ABI = JSON.stringify([
  abiEntry('name', [], 'view'),
  abiEntry('symbol', [], 'view'),
  abiEntry('decimals', [], 'view'),
  abiEntry('totalSupply', [], 'view'),
  abiEntry('balanceOf', ['address'], 'view'),
  abiEntry('allowance', ['address', 'address'], 'view'),
  abiEntry('transfer', ['address', 'uint256']),
  abiEntry('transferFrom', ['address', 'address', 'uint256']),
  abiEntry('approve', ['address', 'uint256']),
]);

describe('Token page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseMetadataPacks.mockReturnValue(tokenLogoPack(false));
    mocks.contractCode = '0x608060405234801561000f57600080fd5b50';
    mocks.contractCodeLoading = false;
    mocks.contractCodeError = undefined;
    mocks.reads = {
      name: 'Mock Token',
      symbol: 'MCK',
      decimals: 18,
      totalSupply: 1_234_500_000_000_000_000_000_000n,
    };
    mocks.settled = true;
    mocks.detection = 'token';
    mocks.transfersData = mocks.scanPage;
    mocks.transfersLoading = false;
    mocks.transfersError = undefined;
    mocks.sourceEnvelope = {
      found: true,
      contractSource: { verificationStatus: 'unverified', abi: '[]' },
    };
    mocks.calls = [];
  });

  it('renders the header with name (symbol), checksummed address and cross-view links', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mock Token (MCK)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ethereum • Chain ID: 1')).toBeInTheDocument();

    const display = getAddress(mocks.testAddress);
    expect(screen.getByText(formatAddr(display))).toBeInTheDocument();

    const contractLink = screen.getByText('View contract page →').closest('a');
    expect(contractLink?.getAttribute('href')).toBe(`/chain/1/contract/${mocks.testAddress}`);
    const addressLink = screen.getByText('View as address →').closest('a');
    expect(addressLink?.getAttribute('href')).toBe(`/chain/1/address/${mocks.testAddress}`);
  });

  it('shows no token logo while the token-logos pack is not installed', async () => {
    renderPage();

    await screen.findByRole('heading', { level: 1, name: 'Mock Token (MCK)' });
    expect(screen.queryByTestId('token-logo')).not.toBeInTheDocument();
  });

  it('renders a 32px token logo beside the title once the token-logos pack is installed', async () => {
    mockUseMetadataPacks.mockReturnValue(tokenLogoPack(true));
    renderPage();

    const heading = await screen.findByRole('heading', { level: 1, name: 'Mock Token (MCK)' });
    const logo = await screen.findByTestId('token-logo');
    expect(logo).toHaveAttribute('width', '32');
    expect(logo).toHaveAttribute('height', '32');
    expect(logo).toHaveAttribute(
      'src',
      `${getApiBase()}/api/chains/1/tokens/${mocks.testAddress}/logo`,
    );
    const titleRow = heading.parentElement?.parentElement;
    expect(titleRow).not.toBeNull();
    expect(titleRow).toContainElement(logo);
  });

  it('renders the overview grid with the existing honesty semantics', async () => {
    renderPage();

    expect(await screen.findByText('Token Overview')).toBeInTheDocument();
    expect(screen.getByText('Name')).toBeInTheDocument();
    expect(screen.getByText('Mock Token')).toBeInTheDocument();
    expect(screen.getByText('Decimals')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('1234500')).toBeInTheDocument();
    expect(screen.getAllByText('ERC-20').some(el => el.dataset.variant === 'success')).toBe(true);
  });

  it('reuses the token-mode scan: every service call carries mode=token at the page-1 key', async () => {
    renderPage();

    await screen.findByText('Token Transfers');
    expect(mocks.calls.length).toBeGreaterThanOrEqual(2);
    for (const args of mocks.calls) {
      expect(args[0]).toBe(1);
      expect(args[1]).toBe(mocks.testAddress);
      expect(args[2]).toBe('0');
      expect(args[3]).toBe(25);
      expect(args[4]).toBeUndefined();
      expect(args[5]).toBe('token');
    }
  });

  it('renders the discovered holders ranking with share percentages', async () => {
    renderPage();

    expect(await screen.findByText('Top Holders (discovered)')).toBeInTheDocument();
    expect(screen.getAllByText('550 MCK').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('300 MCK').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('50 MCK').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('61.11%')).toBeInTheDocument();
    expect(screen.getByText('33.33%')).toBeInTheDocument();
    expect(screen.getByText('5.55%')).toBeInTheDocument();
    expect(
      screen
        .getAllByText(formatAddr(mocks.alice))
        .some(el => el.closest('a')?.getAttribute('href') === `/chain/1/address/${mocks.alice}`),
    ).toBe(true);
  });

  it('renders the mint/burn aggregates BigInt-exactly', async () => {
    renderPage();

    expect(await screen.findByText('Mint / Burn (discovered)')).toBeInTheDocument();
    expect(screen.getByText('Mint events')).toBeInTheDocument();
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('1000 MCK').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('100 MCK').length).toBeGreaterThanOrEqual(1);
  });

  it('carries the discovered caveat under both aggregates and renders token-mode rows', async () => {
    renderPage();

    expect(
      (await screen.findAllByText(/discovered from scanned window — may be incomplete/i)).length,
    ).toBe(2);

    expect(await screen.findByText('400 MCK')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('renders the dedicated not-a-token card for an EOA and parks every scan', async () => {
    mocks.contractCode = '0x';

    renderPage();

    expect(await screen.findByText('This address is not a token contract')).toBeInTheDocument();
    expect(screen.getByText(/externally owned account|EOA/)).toBeInTheDocument();
    const addressLink = screen.getByText('View as address →').closest('a');
    expect(addressLink?.getAttribute('href')).toBe(`/chain/1/address/${mocks.testAddress}`);
    expect(screen.queryByText('View contract page →')).not.toBeInTheDocument();
    expect(screen.queryByText('Token Overview')).not.toBeInTheDocument();
    for (const args of mocks.calls) expect(args[0]).toBe(0);
  });

  it('renders the dedicated card with BOTH links when the probes settled on nothing', async () => {
    mocks.reads = { name: null, symbol: null, decimals: null, totalSupply: null };

    renderPage();

    expect(await screen.findByText('This address is not a token contract')).toBeInTheDocument();
    expect(screen.getByText(/none of the standard token probes/)).toBeInTheDocument();
    expect(screen.getByText('View as address →')).toBeInTheDocument();
    expect(screen.getByText('View contract page →')).toBeInTheDocument();
  });

  it('renders the dedicated card for an EIP-7702 delegated account', async () => {
    mocks.contractCode = `0xef0100${'ab'.repeat(20)}`;

    renderPage();

    expect(await screen.findByText('This address is not a token contract')).toBeInTheDocument();
    expect(screen.getByText(/EIP-7702 delegated account/)).toBeInTheDocument();
    expect(screen.queryByText('View contract page →')).not.toBeInTheDocument();
  });

  it('never mistakes a transport-level probe failure for a not-a-token verdict', async () => {
    mocks.reads = undefined;
    mocks.settled = true;

    renderPage();

    expect(await screen.findByText(/Could not read the token interface/)).toBeInTheDocument();
    expect(screen.queryByText('This address is not a token contract')).not.toBeInTheDocument();
  });

  it('surfaces the checksum tier for an invalid-checksum address (never a valid page)', async () => {
    const checksummed = getAddress(mocks.testAddress);
    const first = checksummed.slice(2, 3);
    const flipped = first === first.toUpperCase() ? first.toLowerCase() : first.toUpperCase();
    const corrupted = `0x${flipped}${checksummed.slice(3)}`;

    renderPage(`/chain/1/token/${corrupted}`);

    expect(await screen.findByText(/invalid checksum/i)).toBeInTheDocument();
    expect(screen.getByText('Open the all-lowercase form →')).toBeInTheDocument();
    expect(screen.queryByText('Token Overview')).not.toBeInTheDocument();
  });

  it('surfaces the format tier for a malformed address', async () => {
    renderPage('/chain/1/token/0x123');

    expect(await screen.findByText(/Not a valid address format/i)).toBeInTheDocument();
  });

  it('shows the checking state while the code read is in flight', async () => {
    mocks.contractCode = undefined;
    mocks.contractCodeLoading = true;

    renderPage();

    expect(await screen.findByText('Checking token contract...')).toBeInTheDocument();
  });

  it('shows the code-read failure instead of a wrong not-a-token verdict', async () => {
    mocks.contractCode = undefined;
    mocks.contractCodeError = new Error('RPC connection refused');

    renderPage();

    expect(await screen.findByText(/Could not read on-chain code/)).toBeInTheDocument();
    expect(screen.queryByText('This address is not a token contract')).not.toBeInTheDocument();
  });

  it('shows the reading state while the token probes are unsettled', async () => {
    mocks.settled = false;

    renderPage();

    expect(await screen.findByText('Reading token interface...')).toBeInTheDocument();
  });

  it('keeps the unknown-standard token honest: warning badge, no holders, amounts not summed', async () => {
    mocks.reads = { name: 'Punks', symbol: 'PUNK', decimals: null, totalSupply: null };

    renderPage();

    expect(
      await screen.findByText('Token (standard unknown — possibly ERC-721)'),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByText('Token (standard unknown — possibly ERC-721)')
        .some(el => el.dataset.variant === 'warning'),
    ).toBe(true);
    expect(screen.queryByText('Top Holders (discovered)')).not.toBeInTheDocument();
    expect(screen.getByText('Mint events')).toBeInTheDocument();
    expect(screen.getByText(/events counted, amounts not summed/)).toBeInTheDocument();
    expect(screen.queryByText('Total Supply')).not.toBeInTheDocument();
    expect(screen.getByText('Punks')).toBeInTheDocument();
  });

  it('keeps the wave-1 mobile convention: stacking rules at 768px and reused machinery', () => {
    const src = readFileSync(resolve(__dirname, '../../..', 'src/views/Token/index.tsx'), 'utf8');
    expect(src.match(/@media \(max-width: 768px\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(src).toContain('flex-wrap: wrap');
    expect(src).toContain('@/views/Address/TokenTransfers');
    expect(src).toContain('@/services/tokenClassification');
    const math = readFileSync(
      resolve(__dirname, '../../..', 'src/views/Token/tokenMath.ts'),
      'utf8',
    );
    expect(math).toContain('computeDiscoveredHolders');
  });

  it('renders the risk-scan card for a verified ABI: severity chips below the overview, expanded evidence, one caveat', async () => {
    mocks.sourceEnvelope = {
      found: true,
      contractSource: { verificationStatus: 'verified', abi: MINTABLE_PAUSABLE_ABI },
    };
    renderPage();

    const overview = await screen.findByText('Token Overview');
    const cardTitle = await screen.findByText('Contract functions (risk scan)');
    expect(
      overview.compareDocumentPosition(cardTitle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const mintChip = screen.getByTestId('abi-risk-flag-mint');
    expect(mintChip).toHaveAttribute('data-severity', 'warning');
    expect(mintChip).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('abi-risk-flag-pausable')).toHaveAttribute(
      'data-severity',
      'warning',
    );
    expect(screen.queryByTestId('abi-risk-detail-mint')).not.toBeInTheDocument();

    fireEvent.click(mintChip);
    const mintDetail = screen.getByTestId('abi-risk-detail-mint');
    expect(mintDetail).toHaveTextContent('Mint function present — supply can change');
    expect(mintDetail).toHaveTextContent('mint(address,uint256)');
    expect(mintChip).toHaveAttribute('aria-expanded', 'true');

    expect(screen.getAllByText(RISK_CAVEAT)).toHaveLength(1);
  });

  it('renders NO risk-scan card while the answer is unverified (page DOM unchanged)', async () => {
    renderPage();

    await screen.findByText('Token Overview');
    expect(screen.queryByText('Contract functions (risk scan)')).not.toBeInTheDocument();
    expect(screen.queryByText(RISK_CAVEAT)).not.toBeInTheDocument();
  });

  it('renders no card when the verified answer carries an empty ABI', async () => {
    mocks.sourceEnvelope = {
      found: true,
      contractSource: { verificationStatus: 'verified', abi: '[]' },
    };
    renderPage();

    await screen.findByText('Token Overview');
    expect(screen.queryByText('Contract functions (risk scan)')).not.toBeInTheDocument();
  });

  it('renders the scanned-clean line for a verified standard ERC-20 ABI', async () => {
    mocks.sourceEnvelope = {
      found: true,
      contractSource: { verificationStatus: 'verified', abi: STANDARD_ERC20_ABI },
    };
    renderPage();

    expect(
      await screen.findByText(
        /No mint, pause, blacklist, upgrade, ownership or fee-control functions found/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('abi-risk-flag-mint')).not.toBeInTheDocument();
    expect(screen.getAllByText(RISK_CAVEAT)).toHaveLength(1);
  });

  it('scans the backend-resolved implementation ABI for proxy tokens', async () => {
    const impl = `0x${'cc'.repeat(20)}`;
    mocks.sourceEnvelope = {
      found: true,
      contractSource: {
        verificationStatus: 'verified',
        abi: JSON.stringify([abiEntry('totalSupply', [], 'view')]),
        isProxy: true,
        implementationAddress: impl,
        implementationContract: {
          verificationStatus: 'verified',
          abi: JSON.stringify([
            abiEntry('transfer', ['address', 'uint256']),
            abiEntry('upgradeTo', ['address']),
          ]),
        },
      },
    };
    renderPage();

    const upgradeChip = await screen.findByTestId('abi-risk-flag-upgradeable');
    expect(upgradeChip).toHaveAttribute('data-severity', 'info');
    fireEvent.click(upgradeChip);
    expect(screen.getByTestId('abi-risk-detail-upgradeable')).toHaveTextContent(
      'upgradeTo(address)',
    );
    expect(screen.getAllByText(RISK_CAVEAT)).toHaveLength(1);
  });

  it('renders Price and Market Cap via DefiLlama when the token is priced', async () => {
    resetPricesForTests();
    const id = `ethereum:${getAddress(mocks.testAddress)}`;
    const now = Math.floor(Date.now() / 1000);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/chart/')) {
          return {
            ok: true,
            json: async () => ({
              coins: {
                [id]: {
                  symbol: 'MCK',
                  confidence: 0.9,
                  prices: [
                    { timestamp: now - 5 * 86_400, price: 2 },
                    { timestamp: now - 3 * 86_400, price: 3.5 },
                    { timestamp: now - 1 * 86_400, price: 3 },
                  ],
                },
              },
            }),
          };
        }
        return { ok: true, json: async () => ({ coins: { [id]: { price: 2.5 } } }) };
      }),
    );

    try {
      renderPage();

      expect(await screen.findAllByText('$2.50')).toHaveLength(2);
      expect(screen.getByText('$3.09M')).toBeInTheDocument();
      expect(screen.getAllByText('via DefiLlama')).toHaveLength(3);
      expect(screen.getAllByTitle(/Price via DefiLlama · updated \d+s ago/)).toHaveLength(2);
      expect(screen.getByText('Low')).toBeInTheDocument();
      expect(screen.getByText('$2.00')).toBeInTheDocument();
      expect(screen.getByText('High')).toBeInTheDocument();
      expect(screen.getByText('$3.50')).toBeInTheDocument();
      expect(screen.getByText('Latest')).toBeInTheDocument();
      expect(screen.getByText('$3.00')).toBeInTheDocument();
      expect(screen.getByText('Live')).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
      resetPricesForTests();
    }
  });

  it('renders no USD rows and no provenance when the price fetch fails', async () => {
    resetPricesForTests();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    try {
      renderPage();

      expect(
        await screen.findByRole('heading', { level: 1, name: 'Mock Token (MCK)' }),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
      });
      expect(screen.queryAllByTitle(/Price via DefiLlama · updated/)).toHaveLength(0);
      expect(screen.queryByText('Price')).not.toBeInTheDocument();
      expect(screen.queryByText('Market Cap')).not.toBeInTheDocument();
      expect(
        await screen.findByText('Price history unavailable — request failed.'),
      ).toBeInTheDocument();
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
      resetPricesForTests();
    }
  });
});
