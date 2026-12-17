// Custom-chain registration routes: let the explorer follow an RPC into
// any EVM chain viem's registry does not ship (anvil 31337, hardhat
// forks, private geth, new L2s). POST probes the endpoint's eth_chainId
// with a raw JSON-RPC request — no shared viem client, because the chain
// is not resolvable yet and a probe must not end up in the manager's
// client cache — 409s when viem already knows the reported id (the ⚙ RPC
// override panel is the right tool for known chains), then persists the
// row, registers it in the runtime registry, and hot-reloads the RPC
// manager so the chain is served immediately. GET applies the same
// URL-secret redaction policy as routes/rpc-config.ts.
import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { createLogger } from '../server/logger';
import { db, customChains } from '../database/init';
import { rpcManager } from '../services/RpcManager';
import { getBuiltInChainInfo, isBuiltInChainProtected } from '../config/chains';
import { registerCustomChain, removeCustomChain } from '../config/customChains';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';
import { redactUrl, requestSeesFullUrl } from '../middleware/rpc-url-visibility';
import { readJsonBody, respondError } from '../util/api-error';
import { errorMessage } from '../util/errorHandler';
import { getValidatedChainId } from '../server/validation';
import { parseHttpUrl, parseStrictInteger } from '../util/validation';
import { parseHexQuantity } from '../util/strictInteger';
import { fetchWithTimeout } from '../util/fetchWithTimeout';
import { chainCacheService } from '../services/ChainCacheService';

const logger = createLogger('custom-chain-routes');

const app = new Hono();

// Probe budget: short — a dead endpoint must not hold the request (and
// its rate-limit token) hostage.
const PROBE_TIMEOUT_MS = 5000;

type ProbeResult =
  | { ok: true; chainId: number }
  | { ok: false; code: 'rpc_unreachable' | 'rpc_invalid_response'; message: string };

// One raw JSON-RPC eth_chainId POST against the candidate endpoint.
// Deliberately not viem: the id is unknown until this answers, and the
// probe must never touch shared client state. Every failure folds into a
// machine-readable code — 'rpc_unreachable' for transport/HTTP failures,
// 'rpc_invalid_response' for an endpoint that answered something that is
// not a positive-integer hex quantity.
async function probeRpcChainId(rpcUrl: string): Promise<ProbeResult> {
  try {
    const res = await fetchWithTimeout(
      rpcUrl,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId' }),
      },
      PROBE_TIMEOUT_MS,
    );

    if (!res.ok) {
      return {
        ok: false,
        code: 'rpc_unreachable',
        message: `The RPC endpoint answered HTTP ${res.status} instead of a JSON-RPC result.`,
      };
    }

    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return {
        ok: false,
        code: 'rpc_invalid_response',
        message: 'The RPC endpoint did not answer with JSON.',
      };
    }

    const result = (body as { result?: unknown } | null)?.result;
    if (typeof result !== 'string' || !/^0x[0-9a-fA-F]+$/.test(result)) {
      return {
        ok: false,
        code: 'rpc_invalid_response',
        message: `The eth_chainId answer was not a hex chain id (got ${JSON.stringify(result)}).`,
      };
    }

    // Canonical hex-quantity reader (util/strictInteger parseHexQuantity,
    // the same leaf the RPC tester and the wallet facade use): BigInt
    // first, then a safe-integer gate, so an id past 2^53 is rejected
    // rather than silently rounded into a fabricated chain id.
    const chainId = parseHexQuantity(result);
    if (chainId === null || chainId <= 0) {
      return {
        ok: false,
        code: 'rpc_invalid_response',
        message: `The eth_chainId answer "${result}" is not a positive integer chain id.`,
      };
    }

    return { ok: true, chainId };
  } catch (error) {
    const reason = errorMessage(error, 'network error');
    return {
      ok: false,
      code: 'rpc_unreachable',
      message: `Could not reach the RPC endpoint: ${reason}`,
    };
  }
}

// List registrations. Open read (the chain selector's "Add chain" flow
// and the unsupported-chain gate need it without an admin token), with
// the full URL only going to readers the CORS policy already trusts —
// same visibility rule as GET /rpc-configs.
app.get('/chains/custom', async c => {
  try {
    const rows = await db.select().from(customChains);

    const seesFullUrl = requestSeesFullUrl(c);

    return c.json({
      chains: rows.map(row => ({
        chainId: row.chainId,
        name: row.name,
        symbol: row.symbol,
        decimals: row.decimals ?? 18,
        rpcUrl: seesFullUrl ? row.rpcUrl : redactUrl(row.rpcUrl),
        urlRedacted: !seesFullUrl,
      })),
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to list custom chains');
    return respondError(c, 500, 'internal_error', 'Failed to list custom chains');
  }
});

// Register a chain. Body { rpcUrl, name?, symbol?, decimals? } — the
// chain id always comes from the endpoint's own eth_chainId answer,
// never from the client. Opt-in admin gate (zero-config local works)
// plus a tight limiter: every accepted submission costs a live network
// probe.
const registerRateLimiter = createRateLimiter({
  name: 'custom-chain-register',
  requestsPerMinute: 5,
  burst: 2,
});

// A registered name is echoed as the X-Chain-Name response header on
// every chain-scoped route (routes/chain-name-header.ts), so new writes
// are kept to one short printable line: 1-64 code points after trimming,
// no control characters (or unpaired surrogates, which the header encoder
// would silently degrade to U+FFFD). Unicode names — CJK, emoji — stay
// valid: the header helper percent-encodes what Latin-1 cannot carry.
const CHAIN_NAME_MAX_CODE_POINTS = 64;
const NAME_FORBIDDEN_CHARS = /[\p{Cc}\p{Cs}]/u;

const validateChainName = (raw: string): string | null => {
  const name = raw.trim();
  const codePoints = Array.from(name).length;
  if (codePoints === 0) return 'name must not be empty';
  if (codePoints > CHAIN_NAME_MAX_CODE_POINTS) {
    return `name must be at most ${CHAIN_NAME_MAX_CODE_POINTS} characters`;
  }
  if (NAME_FORBIDDEN_CHARS.test(name)) {
    return 'name must not contain control characters';
  }
  return null;
};

app.post('/chains/custom', requireAdminTokenIfConfigured, registerRateLimiter, async c => {
  const body = await readJsonBody(c);
  // Destructured from a parsed-JSON value: every field is unknown and
  // must earn its type through the guards below.
  const { rpcUrl, name, symbol, decimals } = (body ?? {}) as Record<string, unknown>;

  if (typeof rpcUrl !== 'string' || rpcUrl === '') {
    return respondError(c, 400, 'invalid_url', 'rpcUrl is required and must be a string');
  }

  const parsedUrl = parseHttpUrl(rpcUrl);
  if (!parsedUrl.ok) {
    return respondError(
      c,
      400,
      'invalid_url',
      parsedUrl.reason === 'protocol'
        ? 'rpcUrl must use the http or https protocol'
        : 'rpcUrl must be a valid absolute URL',
    );
  }

  if (name !== undefined && typeof name !== 'string') {
    return respondError(c, 400, 'invalid_fields', 'name must be a string when present');
  }
  if (name !== undefined) {
    const nameRejection = validateChainName(name);
    if (nameRejection !== null) {
      return respondError(c, 400, 'invalid_name', nameRejection);
    }
  }
  if (
    (symbol !== undefined && (typeof symbol !== 'string' || symbol.trim() === '')) ||
    (decimals !== undefined &&
      (typeof decimals !== 'number' ||
        !Number.isInteger(decimals) ||
        decimals < 0 ||
        decimals > 256))
  ) {
    return respondError(
      c,
      400,
      'invalid_fields',
      'symbol must be a non-empty string and decimals an integer between 0 and 256 when present',
    );
  }

  const probe = await probeRpcChainId(rpcUrl);
  if (!probe.ok) {
    return respondError(c, 502, probe.code, probe.message);
  }

  // viem already shipping the id as a REAL network means the user does
  // not need a custom registration at all — the ⚙ RPC override panel
  // points a known chain at a different endpoint. Say so instead of
  // shadowing viem's metadata. viem's local-dev placeholders (anvil and
  // its 31337 siblings) are exempt: they are templates with loopback
  // defaults, exactly what this flow exists to replace.
  if (isBuiltInChainProtected(probe.chainId)) {
    const known = getBuiltInChainInfo(probe.chainId);
    const knownName = known?.name ?? String(probe.chainId);
    return respondError(
      c,
      409,
      'chain_already_known',
      `The RPC reports chain ID ${probe.chainId}, which this explorer already knows as "${knownName}". ` +
      'Use the RPC override (⚙ RPC panel) for a known chain.',
      {
        existingName: knownName,
        hint: 'Use the RPC override (⚙ RPC panel) for a known chain',
      },
    );
  }

  const effectiveName = name !== undefined ? name.trim() : `Chain ${probe.chainId}`;
  const effectiveSymbol = symbol !== undefined ? symbol.trim() : 'ETH';
  const effectiveDecimals = decimals ?? 18;

  try {
    await db
      .insert(customChains)
      .values({
        chainId: probe.chainId,
        name: effectiveName,
        symbol: effectiveSymbol,
        rpcUrl,
        decimals: effectiveDecimals,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: customChains.chainId,
        set: {
          name: effectiveName,
          symbol: effectiveSymbol,
          rpcUrl,
          decimals: effectiveDecimals,
          updatedAt: new Date(),
        },
      });

    registerCustomChain({
      chainId: probe.chainId,
      name: effectiveName,
      symbol: effectiveSymbol,
      decimals: effectiveDecimals,
      rpcUrl,
    });

    // Same hot-reload contract as POST /rpc-configs: the manager re-reads
    // both tables, so its per-chain client picks the new registration up
    // (and the registry stays mirrored on every path).
    await rpcManager.reloadConfigs();

    return c.json(
      {
        chainId: probe.chainId,
        name: effectiveName,
        symbol: effectiveSymbol,
        decimals: effectiveDecimals,
        rpcUrl,
      },
      201,
    );
  } catch (error) {
    logger.error({ err: error, chainId: probe.chainId }, 'Failed to register custom chain');
    return respondError(c, 500, 'internal_error', 'Failed to register custom chain');
  }
});

// Remove a registration. Gated like the other writes; 404 when nothing
// is registered under the id, 204 on success. The RPC manager reload
// re-reads the table and drops both the client and the registry entry
// (removeCustomChain below is the belt to its braces: a failed reload
// must not leave a stale registration behind). Same bucket as the
// register POST — the reload is the same cost.
app.delete(
  '/chains/custom/:chainId',
  requireAdminTokenIfConfigured,
  registerRateLimiter,
  async c => {
    try {
      const param = c.req.param('chainId');
      // Strict decimal parse: parseInt() accepted a valid prefix, so
      // `:chainId = 31337abc` was read as 31337 and could delete the wrong
      // custom chain registration.
      const chainId = parseStrictInteger(param);
      if (chainId === null || chainId <= 0) {
        return respondError(c, 400, 'invalid_chain_id', 'chainId must be a positive integer');
      }

      const existing = await db
        .select({ chainId: customChains.chainId })
        .from(customChains)
        .where(eq(customChains.chainId, chainId));

      if (existing.length === 0) {
        return respondError(
          c,
          404,
          'not_found',
          `No custom chain is registered for chain ID ${chainId}`,
        );
      }

      await db.delete(customChains).where(eq(customChains.chainId, chainId));

      removeCustomChain(chainId);
      await rpcManager.reloadConfigs();

      return c.body(null, 204);
    } catch (error) {
      logger.error({ err: error }, 'Failed to delete custom chain');
      return respondError(c, 500, 'internal_error', 'Failed to delete custom chain');
    }
  },
);

// Clear a chain's cached data (dev-chain reset recovery — anvil/hardhat
// keeps the chain id but rewinds the head, so the cached contract sources /
// storage layouts AND the browse-cached blocks/transactions for that id
// describe a chain that no longer exists). Opt-in admin gate (clearing
// DuckDB caches is non-destructive: every row refetches on demand) plus a
// tight limiter, matching the register/delete budget above. Scope is every
// chain-scoped cache AND index (events, ranges, deep-scan rows): all of it
// describes the pre-reset chain and rebuilds on demand. Labels, watches,
// custom chains and RPC configs are user configuration and stay; the
// response says so in `scope`.
const chainCacheClearRateLimiter = createRateLimiter({
  name: 'chain-cache-clear',
  requestsPerMinute: 5,
  burst: 2,
});

app.delete(
  '/chains/:chainId/cached-data',
  requireAdminTokenIfConfigured,
  chainCacheClearRateLimiter,
  async c => {
    // Invalid and unsupported ids answer 400 through the shared
    // validator (same convention as every /chains/:chainId route).
    const chainId = getValidatedChainId(c.req.param('chainId'));

    try {
      const cleared = await chainCacheService.clearChainCachedData(chainId);

      return c.json({
        cleared,
        scope: {
          cleared: [
            'contract sources',
            'storage layouts',
            'browse cache (blocks, transactions)',
            'indexed events',
            'indexing ranges',
            'address deep-scan jobs, findings and internal txs',
          ],
          untouched:
            'labels, watches, custom chains and RPC configs — user-owned configuration, not chain data. Caches refetch on demand; indexed rows rebuild by re-indexing/re-scanning',
        },
      });
    } catch (error) {
      logger.error({ err: error, chainId }, 'Failed to clear chain cached data');
      return respondError(c, 500, 'internal_error', 'Failed to clear chain cached data');
    }
  },
);

export default app;
