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

const WEBHOOK_URL_MAX_LENGTH = 512;

const isValidHttpWebhookUrl = (candidate: string): boolean =>
  candidate.length <= WEBHOOK_URL_MAX_LENGTH && parseHttpUrl(candidate).ok;

const watchWriteLimiter = createRateLimiter({
  name: 'watch-writes',
  requestsPerMinute: 5,
  burst: 5,
});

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
    parsedWebhookUrl = undefined;
  } else if (webhookUrl === null) {
    parsedWebhookUrl = null;
  } else if (typeof webhookUrl !== 'string') {
    return {
      error: 'invalid_webhook_url',
      message: 'webhookUrl must be a string when present',
    };
  } else {
    const trimmed = webhookUrl.trim();
    if (trimmed === '') {
      parsedWebhookUrl = null;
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

app.put(
  '/chains/:chainId/watch/:address',
  requireAdminTokenIfConfigured,
  watchWriteLimiter,
  async c => {
    const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
    if ('error' in parsed) return respondError(c, 400, parsed.error, parsed.message);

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

export default app;
