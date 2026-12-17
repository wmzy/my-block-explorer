import { useState, useEffect } from 'react';
import { ApiError } from '@/util/apiError';
import { useReconnectRefetch } from '@/util/useReconnectRefetch';
import { useContractCreation, useContractSource, useStorageLayout } from '@/services/contracts';
import { deriveContractCoverage } from './coverage';
import type { ContractCreationInfo, ContractSource } from './types';
import type { TabId } from './useContractRouteState';

// Server queries behind the contract page (source + creation), the
// storage-coverage gate for the page badge, offline recovery, and the
// page-level state flags derived from them.
export function useContractPageData({
  chainId,
  address,
  activeTab,
  contractTarget,
}: {
  chainId: number;
  address: string;
  activeTab: TabId;
  contractTarget: 'proxy' | 'impl';
}) {
  const {
    data: sourceResponse,
    loading: sourceLoading,
    error: sourceError,
    refetch: refetchSource,
  } = useContractSource(chainId, address);
  const {
    data: creationResponse,
    loading: creationLoading,
    error: creationError,
    refetch: refetchCreation,
  } = useContractCreation(chainId, address);

  const contractSource = sourceResponse?.contractSource as ContractSource | undefined;
  const creationInfo = creationResponse?.found
    ? ((creationResponse?.creation as ContractCreationInfo | undefined) ?? null)
    : null;
  const loading = sourceLoading;
  const error = sourceError?.message ?? null;

  // Storage-coverage gate for the page-level badge: the storage layout is
  // the Storage tab's own lazy query — sticky-armed once that tab is (or
  // has been) open, mirroring the Address page's transfersScanned pattern.
  // Before the first visit the disabled key (chainId 0 / empty address,
  // the service's own no-network shape) resolves undefined; afterwards the
  // page-level hook SHARES the tab's cache entry (same args → same key),
  // so the badge's storage state costs zero extra fetches.
  const [storageVisitedEver, setStorageVisitedEver] = useState(activeTab === 'storage');
  useEffect(() => {
    if (activeTab === 'storage') setStorageVisitedEver(true);
  }, [activeTab]);
  const storageVisited = storageVisitedEver || activeTab === 'storage';
  // Same address the Storage tab reads the layout for (impl toggle → the
  // implementation's layout; everything else → the contract itself).
  const storageLayoutAddress =
    contractTarget === 'impl'
      ? (contractSource?.implementationAddress ?? address)
      : (address);
  const storageLayoutQuery = useStorageLayout(
    storageVisited ? chainId : 0,
    storageVisited ? storageLayoutAddress : '',
  );

  // Backend-offline recovery: reuse the discovery layer's reconnect (the
  // same mechanism the connection badge uses) and refetch once a backend
  // answers — a plain Retry would just fast-fail again while the API base
  // is unset. The idiom lives in util/useReconnectRefetch.
  const { handleRetryConnection, retryingConnection } = useReconnectRefetch(() => void refetchSource());

  // Dedicated not-a-contract 404 (extracted for the badge gate below): the
  // whole page becomes a guidance card, so a coverage chip would only add
  // noise on top of it.
  const isNotAContractState =
    sourceError instanceof ApiError &&
    sourceError.status === 404 &&
    sourceError.code === 'not_a_contract';

  // Page-level coverage aggregate (PM review: one honest chip near the
  // header). Pure derivation in ./coverage, unit-tested there.
  const contractCoverage = deriveContractCoverage({
    source: {
      loading: sourceLoading,
      failed: sourceError !== undefined,
      verificationStatus:
        typeof contractSource?.verificationStatus === 'string'
          ? contractSource.verificationStatus
          : undefined,
    },
    storage: {
      visited: storageVisited,
      loading: storageLayoutQuery.loading,
      failed: storageLayoutQuery.error !== undefined,
      found:
        storageLayoutQuery.data?.found === true && storageLayoutQuery.data?.layout !== undefined,
      inferred: storageLayoutQuery.data?.source === 'evmole',
    },
  });

  return {
    contractSource,
    creationInfo,
    loading,
    error,
    sourceError,
    refetchSource,
    creationLoading,
    creationError,
    refetchCreation,
    handleRetryConnection,
    retryingConnection,
    isNotAContractState,
    contractCoverage,
  };
}
