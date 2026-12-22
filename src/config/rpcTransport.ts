import { getDefaultRpcUrl } from './chains';
import { rpcFallbackUrls } from './rpcFallbacks';

type RpcPlanSource = 'user-config' | 'custom-chain' | 'default';

type RpcTransportPlan = {
  readonly primaryUrl: string;
  readonly fallbackUrls: readonly string[];
  readonly source: RpcPlanSource;
};

export function planRpcTransport(input: {
  chainId: number;
  userConfiguredUrl?: string | null;
  customChainRpcUrl?: string | null;
}): RpcTransportPlan {
  if (input.userConfiguredUrl) {
    return { primaryUrl: input.userConfiguredUrl, fallbackUrls: [], source: 'user-config' };
  }
  if (input.customChainRpcUrl) {
    return { primaryUrl: input.customChainRpcUrl, fallbackUrls: [], source: 'custom-chain' };
  }
  return {
    primaryUrl: getDefaultRpcUrl(input.chainId),
    fallbackUrls: rpcFallbackUrls(input.chainId),
    source: 'default',
  };
}
