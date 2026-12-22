import { invalidateRpcClients } from './realTimeData';
import { errorMessage } from './errorHandler';
import { del, get, post } from '@/util/http';
import { parseHexQuantity } from './strictInteger';

export type RpcConfig = {
  id: string;
  chainId: number;
  name: string;
  url: string;
  isCustom: boolean;
  supportsHistory?: boolean;
  maxEventRange?: number;
};

export type RpcTestResult = {
  status: 'success' | 'failed' | 'testing';
  latency?: number;
  error?: string;
  detectedChainId?: number;
  supportsHistory?: boolean;
  maxEventRange?: number;
};

export async function getRpcConfigs(): Promise<RpcConfig[]> {
  const data = await get<{ configs?: RpcConfig[] }>('/api/rpc-configs');
  return data.configs ?? [];
}

export async function saveRpcConfig(config: {
  chainId: number;
  name: string;
  url: string;
  supportsHistory?: boolean;
  maxEventRange?: number;
}): Promise<void> {
  await post('/api/rpc-configs', config);

  invalidateRpcClients();
}

export async function deleteRpcConfig(chainId: number): Promise<void> {
  await del(`/api/rpc-configs/${chainId}`);

  invalidateRpcClients();
}

export async function testRpcConnection(
  url: string,
  expectedChainId: number,
): Promise<RpcTestResult> {
  const startTime = Date.now();

  try {
    const chainIdResponse = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'eth_chainId',
        params: [],
        id: 1,
      }),
    });

    if (!chainIdResponse.ok) {
      return {
        status: 'failed',
        error: `HTTP ${chainIdResponse.status}: ${chainIdResponse.statusText}`,
      };
    }

    const chainIdData = await chainIdResponse.json();
    if (chainIdData.error) {
      return {
        status: 'failed',
        error: `Chain ID error: ${chainIdData.error.message}`,
      };
    }

    const detectedChainId = parseHexQuantity(chainIdData.result);
    if (detectedChainId === null) {
      return {
        status: 'failed',
        error: `The endpoint's eth_chainId answer was not a hex chain id: ${JSON.stringify(chainIdData.result)}.`,
        latency: Date.now() - startTime,
      };
    }
    const latency = Date.now() - startTime;

    if (detectedChainId !== expectedChainId) {
      return {
        status: 'failed',
        error: `Chain ID mismatch: expected ${expectedChainId}, got ${detectedChainId}`,
        detectedChainId,
        latency,
      };
    }

    const blockNumberResponse = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'eth_blockNumber',
        params: [],
        id: 2,
      }),
    });

    let supportsHistory = false;
    let maxEventRange = 0;

    if (blockNumberResponse.ok) {
      const blockNumberData = await blockNumberResponse.json();
      if (!blockNumberData.error) {
        const currentBlock = parseHexQuantity(blockNumberData.result);
        if (currentBlock !== null) {
          const testBlock = Math.max(1, currentBlock - 1000);
          const historicalResponse = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'eth_getBlockByNumber',
              params: [`0x${testBlock.toString(16)}`, false],
              id: 3,
            }),
          });

          if (historicalResponse.ok) {
            const historicalData = await historicalResponse.json();
            supportsHistory = !historicalData.error && historicalData.result;
          }

          if (supportsHistory) {
            const testRanges = [10000, 5000, 2000, 1000, 500];
            for (const range of testRanges) {
              try {
                const fromBlock = Math.max(1, currentBlock - range);
                const logsResponse = await fetch(url, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    jsonrpc: '2.0',
                    method: 'eth_getLogs',
                    params: [
                      {
                        fromBlock: `0x${fromBlock.toString(16)}`,
                        toBlock: `0x${currentBlock.toString(16)}`,
                        topics: [
                          '0x0000000000000000000000000000000000000000000000000000000000000000',
                        ],
                      },
                    ],
                    id: 4,
                  }),
                });

                if (logsResponse.ok) {
                  const logsData = await logsResponse.json();
                  if (!logsData.error) {
                    maxEventRange = currentBlock - fromBlock + 1;
                    break;
                  }
                }
              } catch {
                continue;
              }
            }
          }
        }
      }
    }

    return {
      status: 'success',
      latency,
      detectedChainId,
      supportsHistory,
      maxEventRange: maxEventRange > 0 ? maxEventRange : undefined,
    };
  } catch (error) {
    return {
      status: 'failed',
      error: errorMessage(error),
      latency: Date.now() - startTime,
    };
  }
}
