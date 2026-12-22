import { createPublicClient, fallback, http, PublicClient } from 'viem';
import { getChainInfo, getEffectiveRpcUrl, type UserRpcConfig } from '../config/chains';
import {
  getCustomChain,
  listCustomChainIds,
  registerCustomChain,
  removeCustomChain,
} from '../config/customChains';
import { planRpcTransport } from '../config/rpcTransport';
import { createLogger } from '../server/logger';
import { errorMessage } from '../util/errorHandler';

const logger = createLogger('rpc-manager');

const DEFAULT_RPC_OPTIONS = {
  timeout: 10_000,
  retryCount: 3,
} as const;

const rpcHostForLog = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return '<invalid-url>';
  }
};
import { db, userRpcConfigs, customChains } from '../database/init';
import { seedBuiltinLabels } from '../database/seedBuiltinLabels';
import { createRetryableDbCall, RpcError, logError } from '../util/errorHandler';

export class RpcManager {
  private clients = new Map<number, PublicClient>();
  private creatingClients = new Map<number, Promise<PublicClient>>();
  private userConfigs = new Map<number, UserRpcConfig>();
  private configsReady: Promise<void> | null = null;

  private ensureConfigs(): Promise<void> {
    this.configsReady ??= this.loadUserConfigs();
    return this.configsReady;
  }

  async reloadConfigs(): Promise<void> {
    const reload = this.loadUserConfigs();
    this.configsReady = reload;
    await reload;
    this.clients.clear();
    this.creatingClients.clear();
  }

  private async loadUserConfigs(): Promise<void> {
    const configs = new Map<number, UserRpcConfig>();

    const loadConfigs = createRetryableDbCall(async () => {
      const rows = await db.select().from(userRpcConfigs);

      for (const config of rows) {
        configs.set(config.chainId, {
          chainId: config.chainId,
          customRpcUrl: config.url ?? undefined,
          ...DEFAULT_RPC_OPTIONS,
        });
      }
    });

    const loadCustomChains = createRetryableDbCall(async () => {
      const rows = await db.select().from(customChains);

      const loadedIds = new Set<number>();
      for (const row of rows) {
        loadedIds.add(row.chainId);
        registerCustomChain({
          chainId: row.chainId,
          name: row.name,
          symbol: row.symbol,
          decimals: row.decimals ?? 18,
          rpcUrl: row.rpcUrl,
        });
        if (!configs.has(row.chainId)) {
          configs.set(row.chainId, {
            chainId: row.chainId,
            customRpcUrl: row.rpcUrl,
            ...DEFAULT_RPC_OPTIONS,
          });
        }
      }

      for (const id of listCustomChainIds()) {
        if (!loadedIds.has(id)) removeCustomChain(id);
      }
    });

    try {
      await loadConfigs();
    } catch (error) {
      logError(error, 'RpcManager.loadUserConfigs');
    }
    try {
      await loadCustomChains();
    } catch (error) {
      logError(error, 'RpcManager.loadCustomChains');
    }

    await seedBuiltinLabels(db);

    this.userConfigs = configs;
  }

  async getClient(chainId: number): Promise<PublicClient> {
    await this.ensureConfigs();

    const existing = this.clients.get(chainId);
    if (existing) return existing;

    let creating = this.creatingClients.get(chainId);
    if (creating === undefined) {
      creating = this.createAndCacheClient(chainId).finally(() => {
        this.creatingClients.delete(chainId);
      });
      this.creatingClients.set(chainId, creating);
    }
    return creating;
  }

  private async createAndCacheClient(chainId: number): Promise<PublicClient> {
    try {
      logger.info({ chainId }, 'Creating new RPC client for chain');
      const config = this.userConfigs.get(chainId);
      logger.info(
        {
          configFound: !!config,
          rpcSource: config?.customRpcUrl !== undefined ? 'user-config' : 'viem-default',
          ...(config?.customRpcUrl !== undefined
            ? { rpcHost: rpcHostForLog(config.customRpcUrl) }
            : {}),
        },
        'RPC config',
      );

      const client = await this.createClient(chainId);
      this.clients.set(chainId, client);
      return client;
    } catch (error) {
      logError(error, 'RpcManager.getClient', { chainId });
      throw new RpcError(
        `Failed to create RPC client for chain ${chainId}`,
        undefined,
        undefined,
        chainId,
      );
    }
  }

  private async createClient(chainId: number): Promise<PublicClient> {
    const viemChain = getChainInfo(chainId);
    if (!viemChain) {
      throw new Error(`Unsupported chain: ${chainId}`);
    }

    const userConfig = this.userConfigs.get(chainId);
    const plan = planRpcTransport({
      chainId,
      userConfiguredUrl: userConfig?.customRpcUrl,
      customChainRpcUrl: getCustomChain(chainId)?.rpcUrl,
    });
    const rpcUrl = plan.primaryUrl;

    logger.info(
      {
        rpcSource: plan.source === 'default' ? 'viem-default' : plan.source,
        rpcHost: rpcHostForLog(rpcUrl),
      },
      'Creating client with RPC URL',
    );

    const transportOptions = {
      timeout: userConfig?.timeout ?? DEFAULT_RPC_OPTIONS.timeout,
      retryCount: userConfig?.retryCount ?? DEFAULT_RPC_OPTIONS.retryCount,
    };
    const primary = http(rpcUrl, transportOptions);
    return createPublicClient({
      chain: viemChain,
      transport:
        plan.fallbackUrls.length > 0
          ? fallback(
              [primary, ...plan.fallbackUrls.map(url => http(url, transportOptions))],
              { rank: false },
            )
          : primary,
    });
  }

  getChainName(chainId: number): string {
    const chain = getChainInfo(chainId);
    return chain?.name ?? `Chain ${chainId}`;
  }

  getUserRpcConfig(chainId: number): UserRpcConfig | undefined {
    return this.userConfigs.get(chainId);
  }

  async testRpcConnection(
    chainId: number,
    rpcUrl?: string,
  ): Promise<{ success: boolean; latency?: number; error?: string }> {
    try {
      const startTime = Date.now();

      const viemChain = getChainInfo(chainId);
      if (!viemChain) {
        return { success: false, error: 'Unsupported chain' };
      }

      const testUrl = rpcUrl ?? getEffectiveRpcUrl(chainId, this.userConfigs.get(chainId));
      const testClient = createPublicClient({
        chain: viemChain,
        transport: http(testUrl, { timeout: 5000 }),
      });

      await testClient.getBlockNumber();

      const latency = Date.now() - startTime;
      return { success: true, latency };
    } catch (error) {
      return {
        success: false,
        error: errorMessage(error, 'Unknown error'),
      };
    }
  }

  cleanup(): void {
    this.clients.clear();
    this.creatingClients.clear();
    this.userConfigs.clear();
  }
}

export const rpcManager = new RpcManager();
