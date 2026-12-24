import { navigate, type BaseRoute, type RouterInstance } from '@native-router/core';
import { useMatched, useRouter } from '@native-router/react';
import { getChainInfo, getChainName } from '@/config/chains';
import { t } from '@/i18n';
import { resolveMainnetDefaultChainId } from '@/util/chainParam';
import { readRememberedChainId, redirectReplace } from '@/views/Home/Landing';

export function chainRedirect<R extends BaseRoute>(
  router: RouterInstance<R>,
  chainId: number,
  path = '',
  { replace = false }: { replace?: boolean } = {},
): void {
  const to = `/chain/${chainId}${path}`;
  void (replace ? redirectReplace(router, to) : navigate(router, to)).catch(() => undefined);
}

// The "Ethereum • Chain ID: 1" subtitle every chain-scoped PageHeader carries.
export const chainPageInfo = (chainId: number): string =>
  t('common.chainPageInfo', { chain: getChainName(chainId), id: chainId });

// Chain-scoped page prologue: :chainId (mainnet default for un-scoped routes), the
// registry entry, and the chain-switch redirect target.
export function useChainPage(routePath: string) {
  const { params, router } = useMatched();
  const rawChainId = params.chainId;
  const currentChainId = resolveMainnetDefaultChainId(rawChainId);
  const chainInfo = getChainInfo(currentChainId);
  const handleChainChange = (newChainId: number) => chainRedirect(router, newChainId, routePath);
  return { rawChainId, currentChainId, chainInfo, handleChainChange };
}

export function useChainlessNav(): {
  navChainId: number;
  handleNavChainChange: (chainId: number) => void;
} {
  const router = useRouter();
  return {
    navChainId: readRememberedChainId() ?? 1,
    handleNavChainChange: (chainId: number) => chainRedirect(router, chainId),
  };
}
