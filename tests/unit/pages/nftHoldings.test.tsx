import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import '@testing-library/jest-dom/vitest';
import { renderNftHoldings } from './helpers/token/renderNftHoldings';
import type { TokenTransfer } from '@/services/tokenTransfers';

type TokenBehavior = 'erc20' | 'erc721' | 'unknown';

type NftHoldingsMocks = {
  chainId: number;
  holder: string;
  other: string;
  token721: string;
  token1155: string;
  tokenErc20: string;
  tokenUnknown: string;
  token721Long: string;
  transfers: TokenTransfer[];
  loading: boolean;
  behavior: Record<string, TokenBehavior>;
  readCalls: string[];
};

const mocks = vi.hoisted((): NftHoldingsMocks => {
  const chainId = 1;
  const holder = '0x1234567890abcdef1234567890abcdef12345678';
  const other = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
  const token721 = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const token1155 = '0xcccccccccccccccccccccccccccccccccccccccc';
  const tokenErc20 = '0xdddddddddddddddddddddddddddddddddddddddd';
  const tokenUnknown = '0xffffffffffffffffffffffffffffffffffffffff';
  const token721Long = '0x9999999999999999999999999999999999999999';
  return {
    chainId,
    holder,
    other,
    token721,
    token1155,
    tokenErc20,
    tokenUnknown,
    token721Long,
    transfers: [] as TokenTransfer[],
    loading: false,
    behavior: {},
    readCalls: [] as string[],
  };
});

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(async () => ({
    readContract: async (call: { address: string; functionName: string }) => {
      mocks.readCalls.push(`${call.address}:${call.functionName}`);
      const behavior = mocks.behavior[call.address] ?? 'unknown';
      if (behavior === 'erc20') {
        if (call.functionName === 'symbol') return 'TKN';
        return 18;
      }
      if (behavior === 'erc721') {
        if (call.functionName === 'symbol') return 'PUNK';
        throw new Error('execution reverted');
      }
      throw new Error('execution reverted');
    },
  })),
}));

function transferRow(fields: Partial<TokenTransfer>): TokenTransfer {
  return {
    txHash: '0xdead',
    blockNumber: 1,
    logIndex: 0,
    token: mocks.token721,
    standard: 'erc20-or-erc721',
    from: mocks.other,
    to: mocks.holder,
    value: '0',
    direction: 'in',
    ...fields,
  };
}

const renderSection = () =>
  renderNftHoldings(() => ({
    transfers: mocks.transfers,
    address: mocks.holder,
    chainId: mocks.chainId,
    loading: mocks.loading,
  }));

const waitForMetaReads = (token: string) =>
  waitFor(() => {
    const calls = mocks.readCalls.filter(call => call.startsWith(`${token}:`));
    expect(calls).toEqual(expect.arrayContaining([`${token}:symbol`, `${token}:decimals`]));
  });

const CAVEAT = 'Discovered from the scanned transfer window — may be incomplete.';

describe('NftHoldings section', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transfers = [];
    mocks.loading = false;
    mocks.behavior = {
      [mocks.token721]: 'erc721',
      [mocks.token721Long]: 'erc721',
      [mocks.tokenErc20]: 'erc20',
    };
    mocks.readCalls = [];
  });

  it('renders one row per NFT contract: link, badge, exact counts, samples, caveat', async () => {
    mocks.transfers = [
      transferRow({ value: '1', blockNumber: 10 }),
      transferRow({ value: '7', blockNumber: 20 }),
      transferRow({ value: '9', blockNumber: 30 }),
      transferRow({ value: '10', blockNumber: 40 }),
      transferRow({
        token: mocks.token1155,
        standard: 'erc1155-single',
        tokenIds: ['5'],
        amounts: ['10'],
        value: '10',
        blockNumber: 50,
      }),
      transferRow({
        token: mocks.token1155,
        standard: 'erc1155-batch',
        tokenIds: ['1', '2'],
        amounts: ['4', '8'],
        value: '12',
        blockNumber: 51,
      }),
    ];
    const { container } = renderSection();

    expect(await screen.findByText('NFT Holdings (discovered)')).toBeInTheDocument();
    expect(screen.getByText('0xbbbbbb...bbbbbb').closest('a')).toHaveAttribute(
      'href',
      `/chain/1/contract/${mocks.token721}`,
    );
    expect(screen.getByText('0xcccccc...cccccc').closest('a')).toHaveAttribute(
      'href',
      `/chain/1/contract/${mocks.token1155}`,
    );
    expect(screen.getByText('ERC-721')).toBeInTheDocument();
    expect(screen.getByText('ERC-1155')).toBeInTheDocument();
    expect(screen.getByText('4 token ids')).toBeInTheDocument();
    expect(screen.getByText('3 ids · 22 units total')).toBeInTheDocument();
    expect(screen.getByText('1, 7, 9 +1 more')).toBeInTheDocument();
    expect(screen.getByText('1, 2, 5')).toBeInTheDocument();
    expect(screen.getAllByText(/last activity block/).map(el => el.textContent)).toEqual([
      'last activity block 40',
      'last activity block 51',
    ]);
    expect(screen.getByText(CAVEAT)).toBeInTheDocument();
    expect(container).not.toBeEmptyDOMElement();
  });

  it('renders nothing for ERC-20-only rows (clean absence, resolved classification)', async () => {
    mocks.transfers = [
      transferRow({ token: mocks.tokenErc20, value: '1500' }),
      transferRow({ token: mocks.tokenErc20, value: '20', from: mocks.holder, to: mocks.other }),
    ];
    const { container } = renderSection();

    await waitForMetaReads(mocks.tokenErc20);
    await waitFor(() => {
      expect(screen.queryByText('NFT Holdings (discovered)')).toBeNull();
      expect(container).toBeEmptyDOMElement();
    });
  });

  it('renders nothing while the first scan is in flight without rows', () => {
    mocks.loading = true;
    mocks.transfers = [];
    const { container } = renderSection();

    expect(container).toBeEmptyDOMElement();
    expect(mocks.readCalls).toEqual([]);
  });

  it('discloses the clamp when an id nets negative in-window', async () => {
    mocks.transfers = [
      transferRow({
        token: mocks.token1155,
        standard: 'erc1155-single',
        tokenIds: ['4'],
        amounts: ['10'],
        value: '10',
        from: mocks.holder,
        to: mocks.other,
        blockNumber: 5,
      }),
      transferRow({
        token: mocks.token1155,
        standard: 'erc1155-single',
        tokenIds: ['4'],
        amounts: ['2'],
        value: '2',
        blockNumber: 6,
      }),
      transferRow({
        token: mocks.token1155,
        standard: 'erc1155-single',
        tokenIds: ['6'],
        amounts: ['1'],
        value: '1',
        blockNumber: 7,
      }),
    ];
    renderSection();

    expect(await screen.findByText('1 id · 1 units total')).toBeInTheDocument();
    expect(
      screen.getByText(
        'more units sent than received within the window — affected ids shown as not held',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(CAVEAT)).toBeInTheDocument();
  });

  it('notes unclassified shared-signature transfers beside real NFT rows', async () => {
    mocks.transfers = [
      transferRow({ value: '5' }),
      transferRow({ token: mocks.tokenUnknown, value: '8' }),
    ];
    renderSection();

    expect(await screen.findByText('1 token id')).toBeInTheDocument();
    expect(
      screen.getByText('1 transfer with unresolved token standard (ERC-20 vs ERC-721) excluded.'),
    ).toBeInTheDocument();
  });

  it('truncates long sample ids and carries the full value in the title', async () => {
    const longId = '340282366920938463463374607431768211456';
    mocks.transfers = [transferRow({ value: longId })];
    renderSection();

    expect(await screen.findByText('34028236...68211456')).toBeInTheDocument();
    expect(screen.getByTitle(longId)).toBeInTheDocument();
  });
});

describe('NftHoldings mobile degradation', () => {
  const src = readFileSync(
    resolve(__dirname, '../../../src/views/Address/NftHoldings.tsx'),
    'utf8',
  );

  it('stacks/left-aligns rows at phone width instead of overflowing', () => {
    expect(src.match(/@media \(max-width: 768px\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(src).toContain('flex-wrap: wrap');
    expect(src).toContain('justify-content: flex-start');
  });
});
