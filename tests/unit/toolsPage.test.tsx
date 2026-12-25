import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { renderAt } from './pages/helpers/testBed';
import './pages/helpers/topNavigationMock';
import ToolsPage, { buildToolCards } from '@/views/Tools';

const NO_CHAIN_REMEMBERED_NOTE =
  'No chain remembered yet — open any chain page first, then this card links there.';

const { mockReadRememberedChainId } = vi.hoisted(() => ({
  mockReadRememberedChainId: vi.fn<() => number | undefined>(),
}));
vi.mock('@/views/Home/Landing', () => ({
  readRememberedChainId: () => mockReadRememberedChainId(),
}));

vi.mock('@/config/chains', () => ({
  getChainName: (chainId: number) => {
    if (chainId === 1) return 'Ethereum';
    if (chainId === 137) return 'Polygon';
    return `Chain ${chainId}`;
  },
}));

const renderTools = () => renderAt('/tools', '/tools', ToolsPage);

const EXPECTED_TOOL_TITLES = [
  'Blocks',
  'Transactions',
  'Pending',
  'Broadcast',
  'Contracts',
  'Tokens',
  'Charts',
  'Watchlist',
  'Search',
  'Signatures',
  'Coverage legend',
  'Help',
  'SQL console',
  'Ops',
  'Backup & restore',
] as const;

const CHAIN_TOOL_PATHS: Array<[title: string, suffix: string]> = [
  ['Blocks', '/blocks'],
  ['Transactions', '/transactions'],
  ['Pending', '/pending'],
  ['Broadcast', '/broadcast'],
  ['Contracts', '/contracts'],
  ['Tokens', '/tokens'],
  ['Charts', '/charts'],
  ['Watchlist', ''],
];

beforeEach(() => {
  vi.clearAllMocks();
  mockReadRememberedChainId.mockReturnValue(137);
});

describe('buildToolCards', () => {
  it('builds exactly one card per expected tool', () => {
    expect(buildToolCards(137, 'Polygon').map(card => card.title)).toEqual([
      ...EXPECTED_TOOL_TITLES,
    ]);
  });

  it('scopes chain cards to the remembered chain and marks only SQL/Ops admin', () => {
    const cards = buildToolCards(137, 'Polygon');
    const byId = new Map(cards.map(card => [card.id, card]));

    expect(byId.get('blocks')?.href).toBe('/chain/137/blocks');
    expect(byId.get('watchlist')?.href).toBe('/chain/137');
    expect(byId.get('search')?.href).toBe('/search');
    expect(byId.get('signatures')?.href).toBe('/signatures');
    expect(byId.get('coverage')?.href).toBe('/about/coverage');
    expect(byId.get('sql')?.href).toBe('/sql');
    expect(byId.get('ops')?.href).toBe('/ops');

    expect(cards.filter(card => card.admin).map(card => card.id)).toEqual(['sql', 'ops']);
  });

  it('labels chain cards with the remembered-chain scope note', () => {
    const cards = buildToolCards(137, 'Polygon');
    for (const card of cards) {
      if (card.href?.startsWith('/chain/')) {
        expect(card.scopeNote).toBe('Polygon · remembered chain');
      } else {
        expect(card.scopeNote).toBeUndefined();
      }
    }
  });

  it('degrades chain cards honestly when nothing is remembered', () => {
    const cards = buildToolCards(undefined, undefined);
    for (const [title] of CHAIN_TOOL_PATHS) {
      const card = cards.find(candidate => candidate.title === title);
      expect(card, `chain card ${title}`).toBeDefined();
      expect(card?.href).toBeNull();
      expect(card?.unavailableNote).toBe(NO_CHAIN_REMEMBERED_NOTE);
    }
    const byId = new Map(cards.map(card => [card.id, card.href]));
    expect(byId.get('search')).toBe('/search');
    expect(byId.get('sql')).toBe('/sql');
  });

  it('keeps Backup & restore informational by design (no link, no degraded note)', () => {
    const remembered = buildToolCards(137, 'Polygon').find(card => card.id === 'backup');
    expect(remembered?.href).toBeNull();
    expect(remembered?.unavailableNote).toBeUndefined();
    expect(remembered?.description).toContain('settings modal');

    const bare = buildToolCards(undefined, undefined).find(card => card.id === 'backup');
    expect(bare?.href).toBeNull();
    expect(bare?.unavailableNote).toBeUndefined();
  });
});

describe('Tools page', () => {
  it('renders one card per expected tool with the palette hint', async () => {
    renderTools();

    expect(await screen.findByRole('heading', { name: 'Tools' })).toBeInTheDocument();
    for (const title of EXPECTED_TOOL_TITLES) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(screen.getByText(/Ctrl\/Cmd\+K/)).toBeInTheDocument();
  });

  it('links chain tools through the remembered chain with an honest scope label', async () => {
    renderTools();

    await screen.findByRole('link', { name: 'Open Blocks' });
    for (const [title, suffix] of CHAIN_TOOL_PATHS) {
      const link = screen.getByRole('link', { name: `Open ${title}` });
      expect(link).toHaveAttribute('href', `/chain/137${suffix}`);
    }
    const globalLinks: Array<[title: string, href: string]> = [
      ['Search', '/search'],
      ['Signatures', '/signatures'],
      ['Coverage legend', '/about/coverage'],
      ['Help', '/help'],
      ['SQL console', '/sql'],
      ['Ops', '/ops'],
    ];
    for (const [title, href] of globalLinks) {
      expect(screen.getByRole('link', { name: `Open ${title}` })).toHaveAttribute('href', href);
    }

    const scopeNotes = screen.getAllByText('Polygon · remembered chain');
    expect(scopeNotes).toHaveLength(CHAIN_TOOL_PATHS.length);
  });

  it('marks exactly the SQL console and Ops cards with an admin chip', async () => {
    renderTools();

    await screen.findByRole('heading', { name: 'SQL console' });
    const chips = screen.getAllByText('admin', { exact: true });
    expect(chips).toHaveLength(2);
  });

  it('renders the Backup & restore card as an honest pointer, not a link', async () => {
    renderTools();

    expect(await screen.findByRole('heading', { name: 'Backup & restore' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Backup & restore' })).not.toBeInTheDocument();
    expect(screen.getByText(/settings modal/)).toBeInTheDocument();
    expect(screen.getByText(/⚙️ RPC/)).toBeInTheDocument();
  });

  it('degrades chain cards honestly when no chain is remembered', async () => {
    mockReadRememberedChainId.mockReturnValue(undefined);
    renderTools();

    const notes = await screen.findAllByText(NO_CHAIN_REMEMBERED_NOTE);
    expect(notes).toHaveLength(CHAIN_TOOL_PATHS.length);
    for (const title of EXPECTED_TOOL_TITLES) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }

    for (const [title] of CHAIN_TOOL_PATHS) {
      expect(screen.queryByRole('link', { name: `Open ${title}` })).not.toBeInTheDocument();
    }

    const hrefs = screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href'))
      .sort();
    expect(hrefs).toEqual([
      '/about/coverage',
      '/help',
      '/ops',
      '/search',
      '/signatures',
      '/sql',
    ]);
    expect(screen.queryByText('Polygon · remembered chain')).not.toBeInTheDocument();
  });
});
