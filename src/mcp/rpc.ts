// RPC gateway for the MCP server: resolves a chainId to a viem public
// client, mirroring the browser's URL precedence (backend-stored user
// rpc-config first, then a user-registered custom chain's url, then the
// viem default) WITHOUT ever touching DuckDB — configs and custom chains
// are fetched from the open REST endpoints and cached briefly. Fetched
// registrations are mirrored into the runtime chain registry
// (config/customChains), so chain METADATA precedence (custom over
// builtin) resolves through the one shared getChainInfo, exactly like
// the backend's RpcManager and the browser. When the backend is down,
// built-in chains still work over viem defaults (RPC reads need no
// backend); chain ids viem does not ship do not.
//
// All viem generic-heavy calls live behind this facade so the tool layer
// depends on a small structural interface (RpcReader) that tests can stub
// without a network.

import { createPublicClient, fallback, http, toHex, TransactionReceiptNotFoundError, type Abi, type AbiFunction, type Address, type Chain, type PublicClient } from 'viem';
import { getChainInfo } from '@/config/chains';
import { planRpcTransport } from '@/config/rpcTransport';
import { listCustomChainIds, registerCustomChain, removeCustomChain, type CustomChain } from '@/config/customChains';
import type { ExplorerApi } from './rest';
import type { BlockTag as ExplorerBlockTag } from '@/types/events';

// viem accepts one more tag than the explorer's range API ('pending').
// The canonical four-member BlockTag lives in types/events; extending it
// here (instead of re-spelling the literal) keeps the two from drifting.
export type BlockTag = ExplorerBlockTag | 'pending';

/** Runtime literal for the tools' zod input schemas — pinned to BlockTag. */
export const MCP_BLOCK_TAGS = [
  'latest',
  'earliest',
  'pending',
  'safe',
  'finalized',
] as const satisfies readonly BlockTag[];

export type BlockRef = { blockNumber: number } | { blockTag: BlockTag };

/** Where the URL we are dialing came from — surfaced to tool callers. */
export type RpcSource = 'user-config' | 'custom-chain' | 'viem-default';

export type ChainMeta = {
  chainId: number;
  name: string;
  symbol: string;
  rpcUrl: string;
  /** Keyless failovers behind a DEFAULT endpoint (empty for explicit choices). */
  fallbackUrls?: readonly string[];
  rpcSource: RpcSource;
};

/**
 * The structural seam the MCP tools consume. RpcGateway below is the real
 * implementation; unit tests provide plain-object stubs.
 */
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
};

type RemoteState = {
  at: number;
  /** chainId → user-configured RPC url (backend rpc_configs), unredacted. */
  configs: Map<number, string>;
  /** chainId → user-registered custom chain row. */
  customs: Map<number, CustomChain>;
};

/** Configs/custom chains change rarely; a short cache keeps tool calls off the REST hot path. */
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

// After a refresh that could not reach the backend, the last good snapshot
// (or the built-in defaults) keeps serving for this long before re-asking —
// never the full REMOTE_TTL_MS, so a recovered backend is picked up quickly.
const REMOTE_UNREACHABLE_RETRY_MS = 5_000;

export class RpcGateway implements RpcReader {
  private remote: RemoteState | null = null;
  private loading: Promise<void> | null = null;
  private retryAt: number | null = null;
  // Deliberately unbounded: one entry per (chainId, rpcUrl) the operator
  // has ever configured in this process — an operator flips RPC URLs a
  // handful of times, so the map stays tiny. NOT cleared on
  // refreshRemote: that would mint fresh viem clients/transports every
  // 60s for every active chain, a worse trade than the bound it removes.
  private readonly clients = new Map<string, PublicClient>();

  constructor(
    private readonly api: ExplorerApi,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private async refreshRemote(): Promise<void> {
    const now = this.now();
    if (this.remote !== null && now - this.remote.at < REMOTE_TTL_MS) return;
    if (this.retryAt !== null && now < this.retryAt) return;
    // Single-flight: concurrent tool calls share one load. The slot is
    // released on SETTLE, not on success: a rejected load left in the slot
    // was replayed by every later tool call for the rest of the process
    // (one transient 5xx from /api/rpc-configs bricked every RPC-backed
    // tool permanently). Every other in-flight cache in this repo
    // (CompileVerifyService, SignatureService, prices, tokenMetadata,
    // nftMetadata, realTimeData's rpc-config load) clears the same way.
    this.loading ??= (async () => {
      const [configs, customs] = await Promise.all([
        this.api.tryGet<RpcConfigsResponse>('/api/rpc-configs'),
        this.api.tryGet<CustomChainsResponse>('/api/chains/custom'),
      ]);
      // null = the backend could not be reached (ExplorerApi.tryGet). That is
      // "unknown", never "empty": folding it into empty maps wiped every
      // custom chain out of the runtime registry and pinned the empty
      // snapshot for a whole TTL, so one blip made the gateway serve viem
      // placeholders for chains it had just been told about. Keep the last
      // good snapshot (stale-while-error) and re-ask after a short backoff.
      if (configs === null || customs === null) {
        this.retryAt = this.now() + REMOTE_UNREACHABLE_RETRY_MS;
        return;
      }
      const configMap = new Map<number, string>();
      for (const row of configs?.configs ?? []) {
        // Redacted entries are unusable (scheme+host only); skip rather
        // than dial a broken URL — same defense the frontend applies.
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
      // Mirror the fetched registrations into the runtime registry
      // (config/customChains — the SAME fallback layer getChainInfo
      // resolves through), exactly the way the backend's RpcManager and
      // the browser's services/customChains do. Custom→builtin chain
      // precedence therefore lives in ONE place (getChainInfo); the
      // registry is reconciled against the table so deleted rows drop
      // out here too.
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
    // The SAME precedence rule as the browser and backend
    // (config/rpcTransport): user config > custom-chain registration >
    // default + keyless failovers. Redacted entries were filtered out
    // during refresh, so every candidate here is callable.
    const plan = planRpcTransport({
      chainId,
      userConfiguredUrl: this.remote?.configs.get(chainId),
      customChainRpcUrl: this.remote?.customs.get(chainId)?.rpcUrl,
    });
    // A default plan for an id no registry knows has nothing to dial.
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
    // Same shared resolver as chainMeta: registrations shadow viem's dev
    // placeholders; a Chain is optional for the actions used here, so
    // unknown ids with only a user-config url still get a working
    // transport.
    const chain = getChainInfo(chainId) ?? undefined;
    if (cached) return { client: cached, chain };
    const primary = http(meta.rpcUrl);
    const client = createPublicClient({
      // A Chain is optional for the actions used here; unknown ids with
      // only a user-config url still get a working transport.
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
    // Pending transactions have no receipt yet; that is a state, not an
    // error. Only viem's receipt-not-found may map to null — anything
    // else is a transport failure and rethrows: swallowing it would
    // launder a failed read into plausible absence for a transaction we
    // already know is mined (the receipt-laundering rule).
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
    // viem folds a successful '0x' getCode read into undefined on some
    // transports; '0x' is the EOA answer either way.
    return { chain, balance, nonce, code: code ?? '0x' };
  }

  async getStorageAt(chainId: number, address: Address, slot: bigint, ref?: BlockRef): Promise<`0x${string}`> {
    const { client } = await this.clientFor(chainId);
    const slotHex = toHex(slot);
    // GetStorageAtParameters is a discriminated union — each branch builds
    // one exact variant instead of spreading a loosely-typed block object.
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
    // Broad `Abi` (not the literal-inferred kind) is the repo's established
    // pattern for runtime-parsed fragments — see util/contractInteraction.readContract.
    const abi = [params.fragment] as Abi;
    return client.readContract({
      address: params.to,
      abi,
      functionName: params.fragment.name,
      args: params.args,
      ...block,
    });
  }
}
