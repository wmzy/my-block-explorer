// Route-table contract: the exact path set, the landing redirect, loader
// wiring on the immutable contract routes, and that each path resolves to
// the intended view module (catches path typos and swapped lazy imports
// without rendering — per-view rendering is covered by the page tests;
// the sole render case is the static /about/coverage deep link, which has
// no page test of its own).
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, View } from '@native-router/react';
import '@testing-library/jest-dom/vitest';

import { routes } from '@/views';
import { contractSourceLoader } from '@/services/dataloaders';

type LazyView = () => Promise<{ default: unknown }>;

const children = (routes.children ?? []) as Array<{
  path?: string;
  redirect?: unknown;
  data?: unknown;
  component?: LazyView;
}>;

const byPath = (path: string) => {
  const route = children.find(r => r.path === path);
  if (!route) throw new Error(`route not found: ${path}`);
  return route;
};

describe('route table', () => {
  it('declares exactly the known flat path set', () => {
    expect(children.map(r => r.path)).toEqual([
      '/',
      '/chain/:chainId',
      '/chain/:chainId/blocks',
      '/chain/:chainId/transactions',
      '/chain/:chainId/pending',
      '/chain/:chainId/broadcast',
      '/chain/:chainId/contracts',
      '/chain/:chainId/tokens',
      '/chain/:chainId/token/:address',
      '/chain/:chainId/charts',
      '/chain/:chainId/block/:blockNumber',
      '/chain/:chainId/tx/:txHash',
      '/chain/:chainId/address/:address',
      '/chain/:chainId/contract/:address',
      '/chain/:chainId/contract/:address/events',
      '/search',
      '/sql',
      '/ops',
      '/signatures',
      '/tools',
      '/help',
      '/help/:topic',
      '/about/coverage',
    ]);
  });

  it('keeps the static copy routes loader-free (no data fetching at all)', () => {
    // The help section and the coverage explainer are pure copy: they
    // must not gain a loader, or a deep link to them would wait on a
    // request that has nothing to request.
    for (const path of ['/help', '/help/:topic', '/about/coverage']) {
      expect(byPath(path).data, path).toBeUndefined();
    }
  });

  it('renders the dynamic landing component on \'/\' (remembered-chain redirect)', async () => {
    // Landing replaces the old static `redirect: {path: '/chain/1'}`: the
    // target is resolved at runtime (remembered chain → preferred chain),
    // so the route table must no longer hardcode any chain target.
    expect(children.every(r => r.redirect === undefined)).toBe(true);
    const load = byPath('/').component as LazyView;
    const mod = await load();
    expect(typeof mod.default).toBe('function');
  });

  it('wires the immutable contract-source loader on both contract routes', () => {
    expect(byPath('/chain/:chainId/contract/:address').data).toBe(contractSourceLoader);
    expect(byPath('/chain/:chainId/contract/:address/events').data).toBe(contractSourceLoader);
  });

  it('resolves each path to its intended view module', async () => {
    // Every registered route, keyed by path, with the module it must load.
    // Identity (not "is a function") is the contract: a swapped or renamed
    // lazy import fails here, and a route missing from this map fails too.
    const expectedViews = {
      '/': () => import('@/views/Home/Landing'),
      '/chain/:chainId': () => import('@/views/Home'),
      '/chain/:chainId/blocks': () => import('@/views/Blocks/List'),
      '/chain/:chainId/transactions': () => import('@/views/Transactions/List'),
      '/chain/:chainId/pending': () => import('@/views/Transactions/Pending'),
      '/chain/:chainId/broadcast': () => import('@/views/Broadcast'),
      '/chain/:chainId/contracts': () => import('@/views/Contracts/List'),
      '/chain/:chainId/tokens': () => import('@/views/Tokens/List'),
      '/chain/:chainId/token/:address': () => import('@/views/Token'),
      '/chain/:chainId/charts': () => import('@/views/Charts'),
      '/chain/:chainId/block/:blockNumber': () => import('@/views/Blocks/Detail'),
      '/chain/:chainId/tx/:txHash': () => import('@/views/Transactions/Detail'),
      '/chain/:chainId/address/:address': () => import('@/views/Address'),
      '/chain/:chainId/contract/:address': () => import('@/views/Contract'),
      '/chain/:chainId/contract/:address/events': () => import('@/views/Contract'),
      '/search': () => import('@/views/Search'),
      '/sql': () => import('@/views/Sql'),
      '/ops': () => import('@/views/Ops'),
      '/signatures': () => import('@/views/Signatures'),
      '/tools': () => import('@/views/Tools'),
      '/help': () => import('@/views/Help'),
      '/help/:topic': () => import('@/views/Help/HelpPage'),
      '/about/coverage': () => import('@/views/Coverage/Legend'),
    } as const;

    expect(Object.keys(expectedViews).sort()).toEqual(children.map(r => r.path).sort());

    for (const [path, loadExpected] of Object.entries(expectedViews)) {
      const load = byPath(path).component as LazyView;
      const [actual, expected] = await Promise.all([load(), loadExpected()]);
      expect(actual.default, `view for ${path}`).toBe(expected.default);
    }
  });
});

describe('/about/coverage deep link', () => {
  it('renders the legend with all six levels and the indexer-comparison section', async () => {
    render(
      <MemoryRouter routes={routes} initialEntries={['/about/coverage']}>
        <View />
      </MemoryRouter>,
    );

    // The lazy view chunk resolves async; every level renders as a term
    // (glyph + chip word) with its definition and example below it.
    const terms = ['Live', 'Cached', 'Discovered', 'Sampled', 'Partial', 'Unavailable'];
    for (const term of terms) {
      expect(await screen.findByText(term)).toBeInTheDocument();
    }
    expect(
      screen.getByText('Why numbers may differ from Etherscan/Blockscout'),
    ).toBeInTheDocument();
  });
});
