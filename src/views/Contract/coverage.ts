import {
  aggregateCoverage,
  type CoverageSource,
  type CoverageSummary,
} from '@/components/ui/CoverageBadge';
import { t } from '@/i18n';

export type ContractCoverageInputs = {
  readonly source: {
    readonly loading: boolean;
    readonly failed: boolean;
    readonly verificationStatus?: string;
  };
  readonly storage: {
    readonly visited: boolean;
    readonly loading: boolean;
    readonly failed: boolean;
    readonly found: boolean;
    readonly inferred: boolean;
  };
};

const sourceAbiSource = ({
  loading,
  failed,
  verificationStatus,
}: ContractCoverageInputs['source']): CoverageSource => {
  if (failed) {
    return {
      level: 'unavailable',
      detail:
        t('contract.coverage.source.failed'),
    };
  }
  if (loading) {
    return { level: 'partial', detail: t('contract.coverage.source.loading') };
  }
  if (verificationStatus === 'verified') {
    return {
      level: 'cached-immutable',
      detail: t('contract.coverage.source.verified'),
    };
  }
  if (verificationStatus === 'partial') {
    return {
      level: 'cached-immutable',
      detail: t('contract.coverage.source.partial'),
    };
  }
  if (verificationStatus === 'unverified') {
    return {
      level: 'unavailable',
      detail:
        t('contract.coverage.source.unverified'),
    };
  }
  return { level: 'partial', detail: t('contract.coverage.source.unknown') };
};

const eventsSource = (): CoverageSource => ({
  level: 'discovered',
  detail:
    t('contract.coverage.events'),
});

const storageLayoutSource = ({
  visited,
  loading,
  failed,
  found,
  inferred,
}: ContractCoverageInputs['storage']): CoverageSource => {
  if (!visited) {
    return {
      level: 'cached-immutable',
      detail:
        t('contract.coverage.storage.cached'),
    };
  }
  if (failed) {
    return {
      level: 'unavailable',
      detail: t('contract.coverage.storage.failed'),
    };
  }
  if (loading) {
    return { level: 'partial', detail: t('contract.coverage.storage.loading') };
  }
  if (found && inferred) {
    return {
      level: 'discovered',
      detail:
        t('contract.coverage.storage.inferred'),
    };
  }
  if (found) {
    return {
      level: 'cached-immutable',
      detail: t('contract.coverage.storage.artifact'),
    };
  }
  return { level: 'unavailable', detail: t('contract.coverage.storage.missing') };
};

export function deriveContractCoverage(inputs: ContractCoverageInputs): CoverageSummary {
  return aggregateCoverage([
    sourceAbiSource(inputs.source),
    eventsSource(),
    storageLayoutSource(inputs.storage),
  ]);
}
