import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { signatureService, type SelectorLookup } from '../services/SignatureService';
import { respondError } from '../util/api-error';

const logger = createLogger('signatures-routes');

const app = new Hono();

const MAX_SELECTORS = 25;

const FUNCTION_SELECTOR_RE = /^0x[0-9a-f]{8}$/;
const EVENT_TOPIC0_RE = /^0x[0-9a-f]{64}$/;

const shapeError = (kind: 'function' | 'event', raw: string) =>
  `Malformed ${kind} selector "${raw}" — expected a 0x-prefixed ${
    kind === 'function' ? '4-byte (8 hex character)' : '32-byte (64 hex character)'
  } value`;

app.get('/signatures', async c => {
  const paramGroups = [
    ['function', c.req.queries('function') ?? []],
    ['event', c.req.queries('event') ?? []],
  ] as const;

  const parsed: SelectorLookup[] = [];
  for (const [kind, values] of paramGroups) {
    for (const value of values) {
      for (const segment of value.split(',')) {
        const selector = segment.trim().toLowerCase();
        if (selector === '') continue;
        const wellFormed =
          kind === 'function'
            ? FUNCTION_SELECTOR_RE.test(selector)
            : EVENT_TOPIC0_RE.test(selector);
        if (!wellFormed) {
          return respondError(c, 400, 'invalid_selector', shapeError(kind, segment));
        }
        parsed.push({ kind, selector });
      }
    }
  }

  const unique = new Map<string, SelectorLookup>();
  for (const request of parsed) unique.set(`${request.kind}:${request.selector}`, request);
  if (unique.size > MAX_SELECTORS) {
    return respondError(
      c,
      400,
      'too_many_selectors',
      `Too many selectors requested (${unique.size}); the limit is ${MAX_SELECTORS} per call`,
    );
  }
  if (unique.size === 0) return c.json({ results: {} });

  try {
    const outcomes = await signatureService.lookup([...unique.values()]);
    const results: Record<string, unknown> = {};
    for (const [selector, outcome] of outcomes) results[selector] = outcome;
    return c.json({ results });
  } catch (error) {
    logger.error({ err: error }, 'signature lookup failed');
    return respondError(c, 500, 'internal_error', 'Signature lookup failed');
  }
});

export default app;
