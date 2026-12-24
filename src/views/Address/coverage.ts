import {
  aggregateCoverage,
  type CoverageSource,
  type CoverageSummary,
} from '@/components/ui/CoverageBadge';
import { t } from '@/i18n';
import { formatNumber } from '@/util/format';

export type AddressCoverageInputs = {
  readonly realtime: { readonly loading: boolean; readonly failed: boolean };
  readonly indexed: { readonly loading: boolean; readonly failed: boolean };
  readonly txHistory: {
    readonly active: boolean;
    readonly loading: boolean;
    readonly failed: boolean;
    readonly coverage?: 'complete' | 'partial' | 'none';
    readonly reason?: string;
    readonly searchWindowBlocks?: number;
    readonly deepScanCoverage?: 'complete' | null;
    readonly sourceHost?: string;
    readonly indexerFallbackHost?: string;
  };
  readonly transfersScan: {
    readonly scanned: boolean;
    readonly loading: boolean;
    readonly failed: boolean;
  };
  readonly labels: { readonly loading: boolean; readonly failed: boolean };
};

const realtimeSource = ({ loading, failed }: AddressCoverageInputs['realtime']): CoverageSource => {
  if (failed) {
    return {
      level: 'unavailable',
      detail: t('address.coverage.realtime.failed'),
    };
  }
  if (loading) {
    return { level: 'partial', detail: t('address.coverage.realtime.loading') };
  }
  return {
    level: 'live',
    detail: t('address.coverage.realtime.live'),
  };
};

const indexedSource = ({ loading, failed }: AddressCoverageInputs['indexed']): CoverageSource => {
  if (failed) {
    return {
      level: 'unavailable',
      detail: t('address.coverage.indexed.failed'),
    };
  }
  if (loading) {
    return {
      level: 'partial',
      detail: t('address.coverage.indexed.loading'),
    };
  }
  return {
    level: 'cached-immutable',
    detail: t('address.coverage.indexed.cached'),
  };
};

const windowPhrase = (blocks: number | undefined): string =>
  blocks !== undefined
    ? t('address.coverage.window.lastBlocks', { count: formatNumber(blocks) })
    : t('address.coverage.window.capped');

const txHistorySource = ({
  active,
  loading,
  failed,
  coverage,
  reason,
  searchWindowBlocks,
  deepScanCoverage,
  sourceHost,
  indexerFallbackHost,
}: AddressCoverageInputs['txHistory']): CoverageSource => {
  if (failed) {
    return {
      level: 'unavailable',
      detail: t('address.coverage.tx.failed'),
    };
  }
  if (!active) {
    return {
      level: 'partial',
      detail: t('address.coverage.tx.deferred'),
    };
  }
  if (loading) {
    return { level: 'partial', detail: t('address.coverage.tx.loading') };
  }
  if (sourceHost !== undefined) {
    return {
      level: 'discovered',
      detail: t('address.coverage.tx.indexed', { host: sourceHost }),
    };
  }
  if (deepScanCoverage === 'complete') {
    return {
      level: 'discovered',
      detail: t('address.coverage.tx.deepScanComplete'),
    };
  }
  if (coverage === 'complete') {
    return {
      level: 'discovered',
      detail: t('address.coverage.tx.complete'),
    };
  }
  if (coverage === 'partial') {
    if (reason === 'no-outgoing-transactions') {
      return {
        level: 'partial',
        detail: t('address.coverage.tx.noOutgoing'),
      };
    }
    if (indexerFallbackHost !== undefined) {
      return {
        level: 'partial',
        detail: t('address.coverage.tx.indexerFallback', {
          host: indexerFallbackHost,
          window: windowPhrase(searchWindowBlocks),
        }),
      };
    }
    return {
      level: 'partial',
      detail: t('address.coverage.tx.heuristic', {
        window: windowPhrase(searchWindowBlocks),
      }),
    };
  }
  if (coverage === 'none') {
    if (reason === 'search-failed') {
      return {
        level: 'unavailable',
        detail: t('address.coverage.tx.searchFailed'),
      };
    }
    if (reason === 'zero-balance') {
      return {
        level: 'unavailable',
        detail: t('address.coverage.tx.zeroBalance'),
      };
    }
    return {
      level: 'unavailable',
      detail: t('address.coverage.tx.none'),
    };
  }
  return {
    level: 'partial',
    detail: t('address.coverage.tx.unknownSource'),
  };
};

const transfersScanSource = ({
  scanned,
  loading,
  failed,
}: AddressCoverageInputs['transfersScan']): CoverageSource => {
  if (failed) {
    return {
      level: 'unavailable',
      detail: t('address.coverage.transfers.failed'),
    };
  }
  if (!scanned) {
    return {
      level: 'partial',
      detail: t('address.coverage.transfers.notScanned'),
    };
  }
  if (loading) {
    return { level: 'partial', detail: t('address.coverage.transfers.loading') };
  }
  return {
    level: 'discovered',
    detail: t('address.coverage.transfers.discovered'),
  };
};

const holdingsSource = (scan: AddressCoverageInputs['transfersScan']): CoverageSource => {
  if (scan.failed) {
    return {
      level: 'unavailable',
      detail: t('address.coverage.holdings.failed'),
    };
  }
  if (!scan.scanned) {
    return {
      level: 'partial',
      detail: t('address.coverage.holdings.notComputed'),
    };
  }
  if (scan.loading) {
    return { level: 'partial', detail: t('address.coverage.holdings.loading') };
  }
  return {
    level: 'discovered',
    detail: t('address.coverage.holdings.discovered'),
  };
};

const labelsSource = ({ loading, failed }: AddressCoverageInputs['labels']): CoverageSource => {
  if (failed) {
    return {
      level: 'unavailable',
      detail: t('address.coverage.labels.failed'),
    };
  }
  if (loading) {
    return { level: 'partial', detail: t('address.coverage.labels.loading') };
  }
  return {
    level: 'cached-immutable',
    detail: t('address.coverage.labels.saved'),
  };
};

export function deriveAddressCoverage(inputs: AddressCoverageInputs): CoverageSummary {
  return aggregateCoverage([
    realtimeSource(inputs.realtime),
    indexedSource(inputs.indexed),
    txHistorySource(inputs.txHistory),
    transfersScanSource(inputs.transfersScan),
    holdingsSource(inputs.transfersScan),
    labelsSource(inputs.labels),
  ]);
}
