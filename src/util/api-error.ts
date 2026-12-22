import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';

type ApiErrorResponse = {
  error: string;
  message: string;
  statusCode: number;
  details?: unknown;
  timestamp: string;
};

export const createApiError = (
  statusCode: number,
  error: string,
  message: string,
  details?: unknown,
): ApiErrorResponse => ({
  error,
  message,
  statusCode,
  details,
  timestamp: new Date().toISOString(),
});

export const respondError = (
  c: Context,
  statusCode: number,
  error: string,
  message?: string,
  details?: unknown,
) => {
  const body = createApiError(statusCode, error, message ?? error, details);
  return c.json(body, statusCode as 400 | 401 | 403 | 404 | 409 | 500 | 502);
};

export async function readJsonBody<T = unknown>(
  c: Context,
  code: string = 'invalid_json',
  message: string = 'Request body must be valid JSON',
): Promise<T> {
  try {
    return await c.req.json();
  } catch {
    throw new HTTPException(400, { res: respondError(c, 400, code, message) });
  }
}

export async function readOptionalJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

export const invalidLimitResponse = (c: Context) =>
  respondError(c, 400, 'invalid_limit', 'limit must be a positive integer');

export const invalidOffsetResponse = (c: Context) =>
  respondError(c, 400, 'invalid_offset', 'offset must be a non-negative integer');
