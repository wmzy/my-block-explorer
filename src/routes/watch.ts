// Watch-subscription routes: the REST surface of services/WatchService.
// Reads are open (a local explorer's subscriptions are the operator's
// own); writes (PUT upsert, DELETE) are gated by
// requireAdminTokenIfConfigured and share one 5/min token bucket, so a
// runaway client cannot hammer the RPC-gated upsert path.
//
// Honesty rules: addresses validate through the same two tiers as every
// other route (getValidatedAddress) and store lowercase (C-3); an upsert
// on a chain without a usable RPC config is a 400 naming the missing
// config (never a silently dead subscription); the per-chain cap is a
// 400 'watch_full', not a silent drop; DELETE of an absent row is 404
// (idempotence would hide typos in the client's key). The events
// endpoint serves the in-memory ring buffer — process-local by design,
// empty after a backend restart (the honest "watching restarts now"
// world of the cursor baseline).
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { createLogger } from '../server/logger';
import { getValidatedChainId, parseChainAndAddressRequest } from '../server/validation';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { redactUrl, requestSeesFullUrl } from '../middleware/rpc-url-visibility';
import { createRateLimiter } from '../middleware/rate-limit';
import { parsePaginationParams, parseHttpUrl } from '../util/validation';
import {
  watchService,
  WATCH_EVENTS_DEFAULT_LIMIT,
  WATCH_EVENTS_MAX_LIMIT,
} from '../services/WatchService';
import { LABEL_MAX_LENGTH } from '../util/labelContract';
import { invalidLimitResponse, readOptionalJsonBody, respondError } from '../util/api-error';

const logger = createLogger('watch-routes');

const app = new Hono();

// Label budget: the canonical address-label cap (util/labelContract,
// the same constant routes/labels.ts enforces) — tightened from the old
// local 100, which only claimed to mirror it.

// Webhook URL budget (the route's half of the contract; the sender side
// lives in util/webhooks.ts).
const WEBHOOK_URL_MAX_LENGTH = 512;

// http(s) only, via the ONE URL validator (util/validation parseHttpUrl —
// the same predicate the custom-chain and rpc-config routes enforce).
const isValidHttpWebhookUrl = (candidate: string): boolean =>
  candidate.length <= WEBHOOK_URL_MAX_LENGTH && parseHttpUrl(candidate).ok;

// 5 writes per minute per client (burst 5): the add/remove gestures of
// one operator, while a script cycling addresses cannot.
const watchWriteLimiter = createRateLimiter({
  name: 'watch-writes',
  requestsPerMinute: 5,
  burst: 5,
});

// :chainId/:address param validation is the shared labels/watch contract
// (parseChainAndAddressRequest): a bare {error: 'invalid_request',
// message} 400, storage keys lowercase (C-3).

// PUT body validation: { label?: string | null, webhookUrl?: string | null }.
// Label: absent body, absent label and null all mean "no label" (cleared
// on the conflict path); a label over the cap is a 400, not a silent
// truncation. Webhook URL: ABSENT means UNCHANGED (the PUT is an
// upsert-by-address, so a label-only re-put must not silently drop a
// configured webhook); null or an empty string means CLEAR; a non-empty
// value must be an http(s) URL of at most 512 chars — anything else is
// a 400 'invalid_webhook_url', never a silent store of a dead endpoint.
// Unknown extra keys are ignored (forward compatibility).
//
// Trust note (deliberate, documented): there is NO SSRF filtering on
// webhook URLs. This is a single-user, locally-run explorer — the
// operator points the webhook at their own Discord/HTTP endpoint, and
// the write is already behind the admin-token gate. Anyone who can PUT
// a webhook URL can also just run the process.
const parseWatchBody = (
  body: unknown,
):
  | { label: string | null; webhookUrl: string | null | undefined }
  | { error: string; message: string } => {
  if (body === undefined || body === null) return { label: null, webhookUrl: undefined };
  if (typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'invalid_label', message: 'Request body must be a JSON object' };
  }
  const { label, webhookUrl } = body as Record<string, unknown>;

  let parsedLabel: string | null;
  if (label === undefined || label === null) {
    parsedLabel = null;
  } else if (typeof label !== 'string') {
    return { error: 'invalid_label', message: 'label must be a string when present' };
  } else {
    const trimmed = label.trim();
    if (trimmed.length > LABEL_MAX_LENGTH) {
      return {
        error: 'invalid_label',
        message: `label must be at most ${LABEL_MAX_LENGTH} characters`,
      };
    }
    parsedLabel = trimmed === '' ? null : trimmed;
  }

  let parsedWebhookUrl: string | null | undefined;
  if (webhookUrl === undefined) {
    parsedWebhookUrl = undefined; // absent = unchanged
  } else if (webhookUrl === null) {
    parsedWebhookUrl = null; // explicit clear
  } else if (typeof webhookUrl !== 'string') {
    return {
      error: 'invalid_webhook_url',
      message: 'webhookUrl must be a string when present',
    };
  } else {
    const trimmed = webhookUrl.trim();
    if (trimmed === '') {
      parsedWebhookUrl = null; // empty string = clear
    } else if (!isValidHttpWebhookUrl(trimmed)) {
      return {
        error: 'invalid_webhook_url',
        message: `webhookUrl must be an http(s) URL of at most ${WEBHOOK_URL_MAX_LENGTH} characters`,
      };
    } else {
      parsedWebhookUrl = trimmed;
    }
  }

  return { label: parsedLabel, webhookUrl: parsedWebhookUrl };
};

// GET /chains/:chainId/watch — list this chain's subscriptions. Every
// error body uses the canonical envelope (the bare-body legacy this route
// once carried is gone; only labels' shared invalid_request stays bare).
app.get('/chains/:chainId/watch', async c => {
  let chainId: number;
  try {
    chainId = getValidatedChainId(c.req.param('chainId'));
  } catch (error) {
    return respondError(
      c,
      400,
      'invalid_request',
      error instanceof HTTPException ? error.message : 'Invalid chain ID',
    );
  }
  try {
    const subscriptions = await watchService.listSubscriptions(chainId);
    // A webhook URL is a bearer secret (Discord-style). Serve the full value
    // only to readers the CORS policy already trusts, mirroring the
    // rpc-configs/custom-chains rule; everyone else gets scheme + host.
    const visible = requestSeesFullUrl(c)
      ? subscriptions
      : subscriptions.map(sub => ({
          ...sub,
          webhookUrl:
            typeof sub.webhookUrl === 'string' ? redactUrl(sub.webhookUrl) : (sub.webhookUrl ?? null),
        }));
    c.header('Cache-Control', 'no-store');
    return c.json({ subscriptions: visible });
  } catch (error) {
    logger.error({ err: error, chainId }, 'Watch list failed');
    return respondError(c, 500, 'internal_error', 'Failed to list watch subscriptions');
  }
});

// PUT /chains/:chainId/watch/:address — upsert. A fresh row starts
// watching at the current head (never history); a re-put only replaces
// the label. 400 rpc_unavailable / watch_full come from the service with
// honest messages naming the fix.
app.put(
  '/chains/:chainId/watch/:address',
  requireAdminTokenIfConfigured,
  watchWriteLimiter,
  async c => {
    const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
    if ('error' in parsed) return respondError(c, 400, parsed.error, parsed.message);

    // An empty body is a valid "no label" upsert.
    const body = await readOptionalJsonBody(c);
    const parsedBody = parseWatchBody(body);
    if ('error' in parsedBody) return respondError(c, 400, parsedBody.error, parsedBody.message);

    try {
      const result = await watchService.upsertSubscription(
        parsed.chainId,
        parsed.address,
        parsedBody.label,
        parsedBody.webhookUrl,
      );
      if (!result.ok) {
        return respondError(c, 400, result.error, result.message);
      }
      c.header('Cache-Control', 'no-store');
      return c.json({ subscription: result.subscription });
    } catch (error) {
      logger.error(
        { err: error, chainId: parsed.chainId, address: parsed.address },
        'Watch upsert failed',
      );
      return respondError(c, 500, 'internal_error', 'Failed to save watch subscription');
    }
  },
);

// DELETE /chains/:chainId/watch/:address — remove. 404 when absent.
app.delete(
  '/chains/:chainId/watch/:address',
  requireAdminTokenIfConfigured,
  watchWriteLimiter,
  async c => {
    const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
    if ('error' in parsed) return respondError(c, 400, parsed.error, parsed.message);

    try {
      const removed = await watchService.removeSubscription(parsed.chainId, parsed.address);
      if (!removed) {
        return respondError(c, 404, 'watch_not_found', 'No such watch subscription');
      }
      return c.body(null, 204);
    } catch (error) {
      logger.error(
        { err: error, chainId: parsed.chainId, address: parsed.address },
        'Watch delete failed',
      );
      return respondError(c, 500, 'internal_error', 'Failed to delete watch subscription');
    }
  },
);

// GET /chains/:chainId/watch/events?limit= — newest ring-buffer events,
// newest-first. default 25, capped at 100 (clamped, not 400: an
// oversized ask is served honestly at the cap); a non-integer or
// non-positive limit is a 400. The chain-id param validates through the
// shared getValidatedChainId exactly like the sibling scan routes
// (transfers/approvals): a bad id throws HTTPException, which api-app's
// onError renders as the canonical error envelope — unlike the list
// endpoint above, this one never had a pinned invalid_request body. The
// limit slot rides the shared parsePaginationParams contract (strict
// decimal parse, below-one reject, over-cap clamp); its 400 keeps this
// endpoint's documented bare {error: 'invalid_limit', message} body.
app.get('/chains/:chainId/watch/events', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));

  const { limit } = parsePaginationParams(undefined, c.req.query('limit'), {
    defaultLimit: WATCH_EVENTS_DEFAULT_LIMIT,
    maxLimit: WATCH_EVENTS_MAX_LIMIT,
  });
  if (limit === null) {
    return invalidLimitResponse(c);
  }

  c.header('Cache-Control', 'no-store');
  return c.json({ events: watchService.recentEvents(chainId, limit) });
});

// Lifecycle: the standalone server starts this watcher (src/server.ts,
// after startup reconciliation) and stops it on shutdown; importing this
// route module must not spawn timers. See api-app.ts's lifecycle note.

export default app;
