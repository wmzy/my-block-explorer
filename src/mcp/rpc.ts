import { createPublicClient, fallback, http, toHex, TransactionReceiptNotFoundError, type Abi, type AbiFunction, type Address, type Chain, type PublicClient } from 'viem';
import { getChainInfo } from '@/config/chains';
import { planRpcTransport } from '@/config/rpcTransport';
import { listCustomChainIds, registerCustomChain, removeCustomChain, type CustomChain } from '@/config/customChains';
import type { ExplorerApi } from './rest';
import type { BlockTag as ExplorerBlockTag } from '@/types/events';
import { clientRequest } from '@/util/traceFormat';

export type BlockTag = ExplorerBlockTag | 'pending';

export const MCP_BLOCK_TAGS = [
  'latest',
  'earliest',
  'pending',
  'safe',
  'finalized',
] as const satisfies readonly BlockTag[];

export type BlockRef = { blockNumber: number } | { blockTag: BlockTag };

export type RpcSource = 'user-config' | 'custom-chain' | 'viem-default';

export type ChainMeta = {
  chainId: number;
  name: string;
  symbol: string;
  rpcUrl: string;
  fallbackUrls?: readonly string[];
  rpcSource: RpcSource;
};

export type RpcReader = {
  chainMeta(chainId: number): Promise<ChainMeta>;
  getBlock(
    chainId: number,
    ref: BlockRef | { blockHash: `0x${string}` },
    includeTransactions: boolean,
  ): Promise<unknown>;
  getTransactionWithReceipt(
    chainId: number,
    hash: `0x${string}`,
  ): Promise<{ transaction: unknown; receipt: unknown | null }>;
  getAddressState(
    chainId: number,
    address: Address,
  ): Promise<{ chain: ChainMeta; balance: bigint; nonce: number; code: `0x${string}` }>;
  getStorageAt(chainId: number, address: Address, slot: bigint, ref?: BlockRef): Promise<`0x${string}`>;
  callReadonly(
    chainId: number,
    params: { to: Address; fragment: AbiFunction; args: readonly unknown[]; ref?: BlockRef },
  ): Promise<unknown>;
  /** Latest block number as a JS safe integer. */
  getBlockNumber(chainId: number): Promise<number>;
  /** Raw `debug_traceTransaction` with an optional tracer config object. */
  debugTrace(chainId: number, hash: `0x${string}`, config?: Record<string, unknown>): Promise<unknown>;
  /** Raw `trace_replayTransaction` for the given trace types (e.g. `['stateDiff']`). */
  traceReplay(chainId: number, hash: `0x${string}`, traceTypes: readonly string[]): Promise<unknown>;
  /** Raw `eth_feeHistory` result for the latest blocks. */
  feeHistory(chainId: number, blockCount: number, rewardPercentiles: readonly number[]): Promise<unknown>;
  /** Raw `eth_getLogs` result; `topic0s` OR-matches the first topic. */
  ethGetLogs(
    chainId: number,
    filter: { address?: Address; fromBlock: number; toBlock: number; topic0s?: readonly string[] },
  ): Promise<unknown>;
  /** ENS forward resolution on the chain's ENS registry (viem `getEnsAddress`). */
  getEnsAddress(chainId: number, name: string): Promise<Address | null>;
};

type RemoteState = {
  at: number;
  configs: Map<number, string>;
  customs: Map<number, CustomChain>;
};

const REMOTE_TTL_MS = 60_000;

type RpcConfigsResponse = {
  configs: Array<{ chainId: number; url: string | null; urlRedacted?: boolean }>;
};
type CustomChainsResponse = {
  chains: Array<{
    chainId: number;
    name: string;
    symbol: string;
    decimals?: number;
    rpcUrl: string;
    urlRedacted?: boolean;
  }>;
};

const REMOTE_UNREACHABLE_RETRY_MS = 5_000;

export class RpcGateway implements RpcReader {
  private remote: RemoteState | null = null;
  private loading: Promise<void> | null = null;
  private retryAt: number | null = null;
  private readonly clients = new Map<string, PublicClient>();

  constructor(
    private readonly api: ExplorerApi,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private async refreshRemote(): Promise<void> {
    const now = this.now();
    if (this.remote !== null && now - this.remote.at < REMOTE_TTL_MS) return;
    if (this.retryAt !== null && now < this.retryAt) return;
    this.loading ??= (async () => {
      const [configs, customs] = await Promise.all([
        this.api.tryGet<RpcConfigsResponse>('/api/rpc-configs'),
        this.api.tryGet<CustomChainsResponse>('/api/chains/custom'),
      ]);
      if (configs === null || customs === null) {
        this.retryAt = this.now() + REMOTE_UNREACHABLE_RETRY_MS;
        return;
      }
      const configMap = new Map<number, string>();
      for (const row of configs?.configs ?? []) {
        if (row.url && row.urlRedacted !== true) configMap.set(row.chainId, row.url);
      }
      const customMap = new Map<number, CustomChain>();
      for (const row of customs?.chains ?? []) {
        if (row.urlRedacted !== true) {
          customMap.set(row.chainId, {
            chainId: row.chainId,
            name: row.name,
            symbol: row.symbol,
            decimals: row.decimals ?? 18,
            rpcUrl: row.rpcUrl,
          });
        }
      }
      for (const custom of customMap.values()) {
        registerCustomChain(custom);
      }
      for (const id of listCustomChainIds()) {
        if (!customMap.has(id)) removeCustomChain(id);
      }
      this.retryAt = null;
      this.remote = { at: this.now(), configs: configMap, customs: customMap };
    })().finally(() => {
      this.loading = null;
    });
    await this.loading;
  }

  async chainMeta(chainId: number): Promise<ChainMeta> {
    await this.refreshRemote();
    const chain = getChainInfo(chainId);
    const plan = planRpcTransport({
      chainId,
      userConfiguredUrl: this.remote?.configs.get(chainId),
      customChainRpcUrl: this.remote?.customs.get(chainId)?.rpcUrl,
    });
    if (chain == null && plan.source === 'default') {
      throw new Error(
        `Unsupported chain id ${chainId} — viem does not ship it and no custom chain is registered${
          this.remote === null ? ' (backend unreachable; start it to load registered custom chains)' : ''
        }. Call list_chains for known ids.`,
      );
    }
    return {
      chainId,
      name: chain?.name ?? `chain ${chainId}`,
      symbol: chain?.nativeCurrency.symbol ?? 'ETH',
      rpcUrl: plan.primaryUrl,
      fallbackUrls: plan.fallbackUrls,
      rpcSource: plan.source === 'default' ? 'viem-default' : plan.source,
    };
  }

  private async clientFor(chainId: number): Promise<{ client: PublicClient; chain?: Chain }> {
    const meta = await this.chainMeta(chainId);
    const cacheKey = `${chainId}:${meta.rpcUrl}`;
    const cached = this.clients.get(cacheKey);
    const chain = getChainInfo(chainId) ?? undefined;
    if (cached) return { client: cached, chain };
    const primary = http(meta.rpcUrl);
    const client = createPublicClient({
      ...(chain ? { chain } : {}),
      transport:
        meta.fallbackUrls !== undefined && meta.fallbackUrls.length > 0
          ? fallback([primary, ...meta.fallbackUrls.map(url => http(url))], { rank: false })
          : primary,
    });
    this.clients.set(cacheKey, client);
    return { client, chain };
  }

  async getBlock(
    chainId: number,
    ref: BlockRef & { blockHash?: `0x${string}` },
    includeTransactions: boolean,
  ): Promise<unknown> {
    const { client } = await this.clientFor(chainId);
    const args =
      ref.blockHash !== undefined
        ? { blockHash: ref.blockHash, includeTransactions }
        : 'blockNumber' in ref
          ? { blockNumber: BigInt(ref.blockNumber), includeTransactions }
          : { tag: ref.blockTag, includeTransactions };
    return client.getBlock(args);
  }

  async getTransactionWithReceipt(
    chainId: number,
    hash: `0x${string}`,
  ): Promise<{ transaction: unknown; receipt: unknown | null }> {
    const { client } = await this.clientFor(chainId);
    const transaction = (await client.getTransaction({ hash })) as { blockNumber: bigint | null } | null;
    let receipt: unknown = null;
    if (transaction !== null && transaction.blockNumber !== null) {
      receipt = await client.getTransactionReceipt({ hash }).catch(error => {
        if (error instanceof TransactionReceiptNotFoundError) return null;
        throw error;
      });
    }
    return { transaction, receipt };
  }

  async getAddressState(
    chainId: number,
    address: Address,
  ): Promise<{ chain: ChainMeta; balance: bigint; nonce: number; code: `0x${string}` }> {
    const { client } = await this.clientFor(chainId);
    const [chain, balance, nonce, code] = await Promise.all([
      this.chainMeta(chainId),
      client.getBalance({ address }),
      client.getTransactionCount({ address }),
      client.getCode({ address }),
    ]);
    return { chain, balance, nonce, code: code ?? '0x' };
  }

  async getStorageAt(chainId: number, address: Address, slot: bigint, ref?: BlockRef): Promise<`0x${string}`> {
    const { client } = await this.clientFor(chainId);
    const slotHex = toHex(slot);
    const value =
      ref === undefined
        ? await client.getStorageAt({ address, slot: slotHex })
        : 'blockNumber' in ref
          ? await client.getStorageAt({ address, slot: slotHex, blockNumber: BigInt(ref.blockNumber) })
          : await client.getStorageAt({ address, slot: slotHex, blockTag: ref.blockTag });
    if (value === undefined) {
      throw new Error(`RPC returned no storage value for slot ${slot} at ${address}`);
    }
    return value;
  }

  async callReadonly(
    chainId: number,
    params: { to: Address; fragment: AbiFunction; args: readonly unknown[]; ref?: BlockRef },
  ): Promise<unknown> {
    const { client } = await this.clientFor(chainId);
    const block: { blockNumber?: bigint; blockTag?: BlockTag } =
      params.ref === undefined
        ? {}
        : 'blockNumber' in params.ref
          ? { blockNumber: BigInt(params.ref.blockNumber) }
          : { blockTag: params.ref.blockTag };
    const abi = [params.fragment] as Abi;
    return client.readContract({
      address: params.to,
      abi,
      functionName: params.fragment.name,
      args: params.args,
      ...block,
    });
  }

  async getBlockNumber(chainId: number): Promise<number> {
    const { client } = await this.clientFor(chainId);
    return Number(await client.getBlockNumber());
  }

  async debugTrace(
    chainId: number,
    hash: `0x${string}`,
    config?: Record<string, unknown>,
  ): Promise<unknown> {
    const { client } = await this.clientFor(chainId);
    return clientRequest(client, {
      method: 'debug_traceTransaction',
      params: config === undefined ? [hash] : [hash, config],
    });
  }

  async traceReplay(
    chainId: number,
    hash: `0x${string}`,
    traceTypes: readonly string[],
  ): Promise<unknown> {
    const { client } = await this.clientFor(chainId);
    return clientRequest(client, {
      method: 'trace_replayTransaction',
      params: [hash, [...traceTypes]],
    });
  }

  async feeHistory(
    chainId: number,
    blockCount: number,
    rewardPercentiles: readonly number[],
  ): Promise<unknown> {
    const { client } = await this.clientFor(chainId);
    return clientRequest(client, {
      method: 'eth_feeHistory',
      params: [toHex(blockCount), 'latest', [...rewardPercentiles]],
    });
  }

  async ethGetLogs(
    chainId: number,
    filter: { address?: Address; fromBlock: number; toBlock: number; topic0s?: readonly string[] },
  ): Promise<unknown> {
    const { client } = await this.clientFor(chainId);
    return clientRequest(client, {
      method: 'eth_getLogs',
      params: [
        {
          ...(filter.address ? { address: filter.address } : {}),
          fromBlock: toHex(filter.fromBlock),
          toBlock: toHex(filter.toBlock),
          ...(filter.topic0s !== undefined && filter.topic0s.length > 0
            ? { topics: [[...filter.topic0s]] }
            : {}),
        },
      ],
    });
  }

  async getEnsAddress(chainId: number, name: string): Promise<Address | null> {
    const { client } = await this.clientFor(chainId);
    return client.getEnsAddress({ name });
  }
}
