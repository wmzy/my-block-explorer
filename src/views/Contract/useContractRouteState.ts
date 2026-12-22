import { useMemo } from 'react';
import { z } from 'zod';
import { useMatched, useSearch, useSetSearch } from '@native-router/react';
import { resolveMainnetDefaultChainId } from '@/util/chainParam';
import { decodeRevokeIntent } from './revokeIntent';

const CONTRACT_TABS = ['source', 'abi', 'interact', 'events', 'storage'] as const;
export type TabId = (typeof CONTRACT_TABS)[number];

const contractSearchSchema = z.object({
  tab: z.enum(CONTRACT_TABS).optional().catch(undefined),
  revoke: z.string().optional().catch(undefined),
  sv: z.string().optional().catch(undefined),
});

export function useContractRouteState() {
  const { params, router, location } = useMatched();
  const setSearch = useSetSearch(contractSearchSchema);
  const { tab: tabParam, revoke: revokeParam, sv: svParam } = useSearch(contractSearchSchema);

  const revokeIntent = useMemo(
    () => (revokeParam !== undefined ? decodeRevokeIntent(revokeParam) : null),
    [revokeParam],
  );

  const chainId = params.chainId;
  const address = params.address;

  const tabFromUrl =
    tabParam ?? (location.pathname.endsWith('/events') ? ('events' as const) : undefined);
  const activeTab: TabId = tabFromUrl ?? 'source';

  const setActiveTab = (tab: TabId) => {
    void setSearch(prev => ({ ...prev, tab }));
  };

  const handleStoragePathChange = (sv: string | undefined) => {
    if (activeTab !== 'storage') return;
    void setSearch(
      prev => {
        if (sv === undefined) {
          const { sv: _removed, ...rest } = prev;
          return rest;
        }
        return { ...prev, sv };
      },
      { replace: true },
    );
  };

  const currentChainId = resolveMainnetDefaultChainId(chainId);

  return {
    chainId,
    address,
    currentChainId,
    router,
    setSearch,
    tabFromUrl,
    revokeIntent,
    svParam,
    activeTab,
    setActiveTab,
    handleStoragePathChange,
  };
}
