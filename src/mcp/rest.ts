import { errorMessage } from '@/util/errorHandler';
import { redactUrlsInText } from '@/util/redactUrlText';

export class McpBackendUnreachableError extends Error {
  constructor(
    public readonly base: string,
    public readonly cause_: unknown,
  ) {
    super(
      `Explorer backend unreachable at ${base} — start it with \`npx my-block-explorer\` ` +
      `(or \`pnpm dev:server\` in the repo), or point EXPLORER_API_URL at a running instance. ` +
      `Detail: ${redactUrlsInText(errorMessage(cause_))}`,
    );
    this.name = 'McpBackendUnreachableError';
  }
}

export class McpApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = 'McpApiError';
  }
}

type FetchLike = (
  url: string,
  init: { signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

const defaultFetch: FetchLike = (url, init) => fetch(url, init);

const REQUEST_TIMEOUT_MS = 30_000;

type QueryValue = string | number | boolean | undefined;

export class ExplorerApi {
  readonly base: string;

  constructor(
    base: string,
    private readonly fetchImpl: FetchLike = defaultFetch,
  ) {
    this.base = base.replace(/\/+$/, '');
  }

  async get<T>(path: string, query?: Record<string, QueryValue>): Promise<T> {
    const url = new URL(`${this.base}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
    }
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await this.fetchImpl(url.toString(), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new McpBackendUnreachableError(this.base, error);
    }
    const body = await response.text();
    if (!response.ok) {
      throw toApiError(response.status, body);
    }
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new McpApiError(response.status, undefined, `Backend returned non-JSON body: ${body.slice(0, 200)}`);
    }
  }

  async tryGet<T>(path: string, query?: Record<string, QueryValue>): Promise<T | null> {
    try {
      return await this.get<T>(path, query);
    } catch (error) {
      if (error instanceof McpBackendUnreachableError) return null;
      throw error;
    }
  }
}

function toApiError(status: number, body: string): McpApiError {
  let code: string | undefined;
  let envelopeMessage = '';
  try {
    const parsed = JSON.parse(body) as { error?: unknown; message?: unknown; code?: unknown };
    if (typeof parsed.error === 'string') code = parsed.error;
    if (typeof parsed.code === 'string' && parsed.code !== '') code = parsed.code;
    if (typeof parsed.message === 'string' && parsed.message !== '') envelopeMessage = parsed.message;
    else if (typeof parsed.error === 'string') envelopeMessage = parsed.error;
  } catch {
    // Non-JSON body — fall through to the raw text.
  }
  if (envelopeMessage === '') envelopeMessage = body.slice(0, 200) || `HTTP ${status}`;
  return new McpApiError(
    status,
    code,
    `Backend answered HTTP ${status}${code !== undefined ? ` (${code})` : ''}: ${envelopeMessage}`,
  );
}
