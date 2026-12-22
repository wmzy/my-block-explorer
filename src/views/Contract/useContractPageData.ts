import { useState, useEffect } from 'react';
import { ApiError } from '@/util/apiError';
import { useReconnectRefetch } from '@/util/useReconnectRefetch';
import { useContractCreation, useContractSource, useStorageLayout } from '@/services/contracts';
import { deriveContractCoverage } from './coverage';
import type { ContractCreationInfo, ContractSource } from './types';
import type { TabId } from './useContractRouteState';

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

  const [storageVisitedEver, setStorageVisitedEver] = useState(activeTab === 'storage');
  useEffect(() => {
    if (activeTab === 'storage') setStorageVisitedEver(true);
  }, [activeTab]);
  const storageVisited = storageVisitedEver || activeTab === 'storage';
  const storageLayoutAddress =
    contractTarget === 'impl'
      ? (contractSource?.implementationAddress ?? address)
      : (address);
  const storageLayoutQuery = useStorageLayout(
    storageVisited ? chainId : 0,
    storageVisited ? storageLayoutAddress : '',
  );

  const { handleRetryConnection, retryingConnection } = useReconnectRefetch(() => void refetchSource());

  const isNotAContractState =
    sourceError instanceof ApiError &&
    sourceError.status === 404 &&
    sourceError.code === 'not_a_contract';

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
