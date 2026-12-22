import type { Log } from 'viem';
import { sleep } from '../util/errorHandler';
import { isShrinkableProviderError } from '../util/providerErrors';
import type { rpcManager } from './RpcManager';
import {
  getProviderSpanCeiling,
  recordProviderSpanCeiling,
  recordProviderSpanSuccess,
} from './providerCeilings';

type LogsClient = Pick<Awaited<ReturnType<typeof rpcManager.getClient>>, 'getLogs'>;

type FetchLogsAdaptiveOptions = {
  minSpan: bigint;
  // Transient (non-shrinkable) errors: maxRetries - 1 retries with a linear backoff.
  maxRetries?: number;
  retryDelayMs?: number;
  onSpanShrunk?: (info: { fromBlock: bigint; span: bigint; err: unknown }) => void;
};

// Paginates eth_getLogs over [fromBlock, toBlock], shrinking the span when the provider
// rejects it (range/result cap) and remembering the accepted / rejected ceilings.
export const fetchLogsAdaptive = async (
  client: LogsClient,
  chainId: number,
  address: `0x${string}`,
  fromBlock: bigint,
  toBlock: bigint,
  options: FetchLogsAdaptiveOptions,
): Promise<Log[]> => {
  const { minSpan, maxRetries = 1, retryDelayMs = 0, onSpanShrunk } = options;
  const remembered = await getProviderSpanCeiling(chainId, 'getLogs');
  const window = toBlock - fromBlock + 1n;
  let span = remembered !== undefined && remembered < window ? remembered : window;

  const logs: Log[] = [];
  let cursor = fromBlock;
  let attempt = 0;
  while (cursor <= toBlock) {
    let spanTo = cursor + span - 1n;
    if (spanTo > toBlock) spanTo = toBlock;
    try {
      const part = await client.getLogs({ address, fromBlock: cursor, toBlock: spanTo });
      recordProviderSpanSuccess(chainId, 'getLogs', span);
      logs.push(...part);
      cursor = spanTo + 1n;
      attempt = 0;
    } catch (err) {
      if (isShrinkableProviderError(err) && span > minSpan) {
        const halved = span / 2n;
        span = halved < minSpan ? minSpan : halved;
        recordProviderSpanCeiling(chainId, 'getLogs', span);
        onSpanShrunk?.({ fromBlock: cursor, span, err });
        attempt = 0;
        continue;
      }
      if (attempt >= maxRetries - 1) throw err;
      attempt += 1;
      if (retryDelayMs > 0) await sleep(retryDelayMs * attempt);
    }
  }
  return logs;
};
