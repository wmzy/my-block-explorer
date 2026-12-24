import {
  aggregateCoverage,
  type CoverageLevel,
  type CoverageSummary,
} from '@/components/ui/CoverageBadge';
import { t } from '@/i18n';
import type { MessageKey } from '@/i18n/catalog/en';

type CoverageRouteDetailKey = Extract<MessageKey, `coverage.route.${string}`>;

type RouteCoverageDeclaration =
  | { readonly kind: 'static' }
  | {
    readonly kind: 'data';
    readonly level: CoverageLevel;
    readonly detailKey: CoverageRouteDetailKey;
    readonly badge: boolean;
  };

export const ROUTE_COVERAGE: Readonly<Record<string, RouteCoverageDeclaration>> = {
  '/': { kind: 'static' },

  '/chain/:chainId': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.home',
    badge: false,
  },
  '/chain/:chainId/blocks': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.blocks',
    badge: false,
  },
  '/chain/:chainId/transactions': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.transactions',
    badge: false,
  },
  '/chain/:chainId/pending': {
    kind: 'data',
    level: 'sampled',
    detailKey: 'coverage.route.pending',
    badge: true,
  },
  '/chain/:chainId/broadcast': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.broadcast',
    badge: false,
  },
  '/chain/:chainId/dev': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.dev',
    badge: false,
  },
  '/chain/:chainId/contracts': {
    kind: 'data',
    level: 'cached-immutable',
    detailKey: 'coverage.route.contracts',
    badge: true,
  },
  '/chain/:chainId/tokens': {
    kind: 'data',
    level: 'sampled',
    detailKey: 'coverage.route.tokens',
    badge: true,
  },
  '/chain/:chainId/token/:address': {
    kind: 'data',
    level: 'discovered',
    detailKey: 'coverage.route.token',
    badge: true,
  },
  '/chain/:chainId/charts': {
    kind: 'data',
    level: 'sampled',
    detailKey: 'coverage.route.charts',
    badge: true,
  },
  '/chain/:chainId/block/:blockNumber': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.block',
    badge: false,
  },
  '/chain/:chainId/tx/:txHash': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.transaction',
    badge: false,
  },
  '/chain/:chainId/address/:address': {
    kind: 'data',
    level: 'discovered',
    detailKey: 'coverage.route.address',
    badge: true,
  },
  '/chain/:chainId/contract/:address': {
    kind: 'data',
    level: 'discovered',
    detailKey: 'coverage.route.contract',
    badge: true,
  },
  '/chain/:chainId/contract/:address/events': {
    kind: 'data',
    level: 'discovered',
    detailKey: 'coverage.route.contractEvents',
    badge: true,
  },

  '/search': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.search',
    badge: false,
  },
  '/sql': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.sql',
    badge: false,
  },
  '/ops': {
    kind: 'data',
    level: 'live',
    detailKey: 'coverage.route.ops',
    badge: false,
  },
  '/signatures': {
    kind: 'data',
    level: 'cached-immutable',
    detailKey: 'coverage.route.signatures',
    badge: true,
  },

  '/tools': { kind: 'static' },
  '/help': { kind: 'static' },
  '/help/:topic': { kind: 'static' },
  '/about/coverage': { kind: 'static' },
};

export function dataCoverageProps(routePath: string): CoverageSummary {
  const declaration = ROUTE_COVERAGE[routePath];
  if (declaration === undefined) {
    throw new Error(`dataCoverageProps: no coverage declaration for "${routePath}"`);
  }
  if (declaration.kind !== 'data') {
    throw new Error(`dataCoverageProps: "${routePath}" is declared static (no data surface)`);
  }
  return aggregateCoverage([{ level: declaration.level, detail: t(declaration.detailKey) }]);
}
