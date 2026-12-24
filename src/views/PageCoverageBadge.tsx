import { css } from '@linaria/core';
import {
  aggregateCoverage,
  CoverageBadge,
  type CoverageSource,
} from '@/components/ui/CoverageBadge';
import { useLocale } from '@/i18n';
import { ROUTE_COVERAGE, dataCoverageProps } from './dataCoverage';

const gap = css`
  margin: 0 0 var(--haze-space-4) 0;
`;

export function PageCoverageBadge({
  routePath,
  sources,
}: {
  routePath: string;
  sources?: readonly CoverageSource[];
}) {
  useLocale();
  const declaration = ROUTE_COVERAGE[routePath];
  if (declaration?.kind !== 'data' || !declaration.badge) {
    return null;
  }
  if (sources === undefined) {
    return <CoverageBadge {...dataCoverageProps(routePath)} className={gap} />;
  }
  return <CoverageBadge {...aggregateCoverage(sources)} className={gap} />;
}
