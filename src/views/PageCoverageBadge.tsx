// Shared page-level coverage chip for routes the manifest marks `badge: true`.
//
// Pages name their route path; the manifest decides whether a badge exists
// and which level/detail it carries, so the UI cannot drift from the
// declaration the structural test pins. (Address and Contract keep their
// own derived badges — their sources are runtime-dependent; the manifest
// still records the page-level declaration for both.)
import { css } from '@linaria/core';
import {
  aggregateCoverage,
  CoverageBadge,
  type CoverageSource,
} from '@/components/ui/CoverageBadge';
import { ROUTE_COVERAGE, dataCoverageProps } from './dataCoverage';

const gap = css`
  margin: 0 0 var(--haze-space-4) 0;
`;

export function PageCoverageBadge({
  routePath,
  sources,
}: {
  routePath: string;
  /**
   * Runtime sources for this render (worst-of aggregation). When omitted the
   * page falls back to its static manifest declaration — correct for pages
   * whose data cannot fail independently, insufficient where a failed
   * section would otherwise keep showing the healthy level.
   */
  sources?: readonly CoverageSource[];
}) {
  const declaration = ROUTE_COVERAGE[routePath];
  if (declaration?.kind !== 'data' || !declaration.badge) {
    return null;
  }
  if (sources === undefined) {
    return <CoverageBadge {...dataCoverageProps(routePath)} className={gap} />;
  }
  return <CoverageBadge {...aggregateCoverage(sources)} className={gap} />;
}
