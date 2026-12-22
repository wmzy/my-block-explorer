import { createDataLoader } from '@/util/dataLoader';

import { contractSourceCache, fetchContractSource, IMMUTABLE_CACHE_TIME } from './contracts';
import { parseChainIdParam } from '@/util/chainParam';

type ChainAddressParams = { params: { chainId: string; address: string } };

export const chainAddressKey = ({ params }: ChainAddressParams): [number, string] => [
  parseChainIdParam(params.chainId) ?? 0,
  params.address,
];

export const [contractSourceLoader, useContractSourceData] = createDataLoader({
  fetch: fetchContractSource,
  cache: contractSourceCache,
  keyOf: chainAddressKey,
  staleTime: IMMUTABLE_CACHE_TIME,
});
