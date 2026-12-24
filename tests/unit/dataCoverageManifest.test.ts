import { describe, it, expect } from 'vitest';

import { routes } from '@/views';
import { ROUTE_COVERAGE, dataCoverageProps } from '@/views/dataCoverage';
import { deriveContractCoverage } from '@/views/Contract/coverage';
import { getLocale, setLocale } from '@/i18n/locale';

const routePaths = ((routes.children ?? []) as Array<{ path?: string }>)
  .map(route => route.path)
  .filter((path): path is string => path !== undefined);

describe('data coverage manifest', () => {
  it('declares exactly one entry per route, both directions', () => {
    expect([...routePaths].sort()).toEqual([...Object.keys(ROUTE_COVERAGE)].sort());
  });

  it('gives every data surface a non-empty detail in both locales and a known level', () => {
    const levels = new Set([
      'live',
      'cached-immutable',
      'discovered',
      'sampled',
      'partial',
      'unavailable',
    ]);
    const previous = getLocale();
    try {
      for (const locale of ['en', 'zh-CN'] as const) {
        setLocale(locale);
        for (const [path, declaration] of Object.entries(ROUTE_COVERAGE)) {
          if (declaration.kind !== 'data') continue;
          expect(declaration.detailKey.startsWith('coverage.route.'), path).toBe(true);
          const detail = dataCoverageProps(path).detail.join('\n');
          expect(detail.trim().length, `${locale} ${path}`).toBeGreaterThan(20);
          expect(levels.has(declaration.level), path).toBe(true);
        }
      }
    } finally {
      setLocale(previous);
    }
  });

  it('requires the page-level badge on every non-live data surface', () => {
    for (const [path, declaration] of Object.entries(ROUTE_COVERAGE)) {
      if (declaration.kind !== 'data') continue;
      if (declaration.level !== 'live') {
        expect(declaration.badge, `${path} (${declaration.level}) must render a badge`).toBe(true);
      }
    }
  });

  it('matches the level the Contract page actually derives (manifest = fixture)', () => {
    const rendered = deriveContractCoverage({
      source: { loading: false, failed: false, verificationStatus: 'verified' },
      storage: { visited: false, loading: false, failed: false, found: false, inferred: false },
    });
    expect(dataCoverageProps('/chain/:chainId/contract/:address').level).toBe(rendered.level);
    expect(dataCoverageProps('/chain/:chainId/contract/:address/events').level).toBe(
      rendered.level,
    );
  });

  it('declares the tokens page at the sampled level its prices impose', () => {
    expect(dataCoverageProps('/chain/:chainId/tokens').level).toBe('sampled');
  });

  it('builds badge props for data routes and refuses static ones', () => {
    const summary = dataCoverageProps('/chain/:chainId/token/:address');
    expect(summary.level).toBe('discovered');
    expect(summary.label).toBe('Data coverage: discovered');
    expect(summary.detail).toHaveLength(1);
    expect(() => dataCoverageProps('/help')).toThrow(/static/);
    expect(() => dataCoverageProps('/not/a/route')).toThrow(/no coverage declaration/);
  });
});
