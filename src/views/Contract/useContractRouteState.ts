import { useMemo } from 'react';
import { z } from 'zod';
import { useMatched, useSearch, useSetSearch } from '@native-router/react';
import { resolveMainnetDefaultChainId } from '@/util/chainParam';
import { decodeRevokeIntent } from './revokeIntent';

// Tab state lives in the ?tab= search param (kept in the URL on tab clicks
// so reloads/back land on the same tab). Unknown values degrade to the
// default tab instead of failing the search parse.
const CONTRACT_TABS = ['source', 'abi', 'interact', 'events', 'storage'] as const;
export type TabId = (typeof CONTRACT_TABS)[number];

const contractSearchSchema = z.object({
  tab: z.enum(CONTRACT_TABS).optional().catch(undefined),
  // Encoded in-product revoke intent (views/Contract/revokeIntent.ts):
  // a plain string here — decodeRevokeIntent validates the shape and any
  // junk degrades to "no intent" (the Interact panel renders as usual).
  revoke: z.string().optional().catch(undefined),
  // Encoded storage-explorer drill path (columnModel's encodeStoragePath):
  // a plain string here — decodeStoragePath validates the shape and any
  // junk degrades to the root column. Written only by the Storage tab.
  sv: z.string().optional().catch(undefined),
});

// Route state of the contract page: the chain/address params (strict chain
// parse included), the ?tab= search param and the ?revoke= intent decoded
// from it.
export function useContractRouteState() {
  const { params, router, location } = useMatched();
  const setSearch = useSetSearch(contractSearchSchema);
  const { tab: tabParam, revoke: revokeParam, sv: svParam } = useSearch(contractSearchSchema);

  // Decoded ?revoke= intent (null when absent or malformed) — flows into
  // the Interact tab's pre-filled revoke form.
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
    // Push, not replace (same as the Address page's selectActivityTab):
    // a tab switch is user navigation, so the browser Back returns to the
    // previous tab instead of leaving the page. The functional form keeps
    // sibling params (?revoke= rides along until the user navigates away).
    void setSearch(prev => ({ ...prev, tab }));
  };

  // Storage-explorer drill path (?sv=) writes: replace (column navigation
  // is view state, not a history entry) and only while the Storage tab is
  // the active one — StoragePanel unmounts on tab switches so its
  // callbacks cannot fire afterwards; the activeTab check is a defensive
  // second gate. Root clears the param instead of serializing it.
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

  // Strict parse (parseChainIdParam): Number() read '0x1a' as 26 and '1e5'
  // as 100000, so a hand-typed chain in the URL silently loaded — and
  // cached under — a chain the user never asked for. The helper is the
  // canonical two-tier rule (undefined param → mainnet, malformed → 0)
  // its Home/Charts/Blocks siblings use. An unparseable param becomes 0,
  // which isChainSupported rejects, so it renders the same
  // UnsupportedChainState recovery as a genuinely unknown chain.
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
