import * as ff from 'fetch-fun';

import { getAdminToken } from '@/util/adminAuth';
import { getApiBase } from '@/util/apiBase';
import { ApiError } from '@/util/apiError';

export function parseHttpErrorBody(e: ff.HTTPError): {
  message?: string;
  errorText?: string;
  code?: string;
  details?: unknown;
} {
  const body: Record<string, unknown> =
    typeof e.data === 'object' && e.data !== null ? (e.data as Record<string, unknown>) : {};
  return {
    message: typeof body.message === 'string' ? body.message : undefined,
    errorText: typeof body.error === 'string' ? body.error : undefined,
    code: typeof body.code === 'string' ? body.code : undefined,
    details: 'details' in body ? body.details : undefined,
  };
}

function toApiError(e: ff.HTTPError): ApiError {
  const { message, errorText, code, details } = parseHttpErrorBody(e);
  return new ApiError(message ?? errorText ?? `HTTP ${e.status}`, e.status, code, details);
}

const base = ff
  .create()
  .pipe(ff.header, 'content-type', 'application/json')
  .pipe(ff.header, 'accept', 'application/json')
  .pipe(ff.timeout, 10_000)
  .pipe(ff.mapError, (e: unknown) => {
    if (e instanceof ff.HTTPError) return toApiError(e);
    if (e instanceof ff.TimeoutError) {
      return new ApiError('Request timeout', 408);
    }
    if (e instanceof ff.NetworkError) {
      return new ApiError(e.message, 0);
    }
    return e;
  });

declare const apiBrand: unique symbol;

export type ApiClient = ff.Options & ff.Pipe & { readonly [apiBrand]: never };

export const api: ApiClient = base as unknown as ApiClient;

export const longRunningApi: ApiClient = api.pipe(ff.timeout, 35_000);

function based(o: ApiClient): ff.Options {
  let chain = ff.baseUrl(o, getApiBase());
  const token = getAdminToken();
  if (token) chain = ff.header(chain, 'x-admin-token', token);
  return chain;
}

export function withSignal<T extends ff.Options>(o: T, signal?: AbortSignal): T {
  return { ...o, signal };
}

function backendUnconnected<T>(): Promise<T> {
  return Promise.reject(new ApiError('Backend not connected — indexed data unavailable', 0));
}

export function isBackendUnreachable(e: unknown): e is ApiError {
  return e instanceof ApiError && e.status === 0;
}

export function get<T = unknown>(
  url: string,
  params?: Record<string, string | number | undefined>,
  o: ApiClient = api,
): Promise<T> {
  if (getApiBase() === '') return backendUnconnected<T>();
  let chain = ff.url(ff.method(based(o), 'get'), url);
  if (params) {
    const defined = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined),
    ) as Record<string, string | number | boolean>;
    chain = ff.query(chain, defined);
  }
  return ff.fetchJSON<T>(chain) as Promise<T>;
}

export function del<T = unknown>(url: string, o: ApiClient = api): Promise<T> {
  if (getApiBase() === '') return backendUnconnected<T>();
  return ff.fetchJSON<T>(ff.url(ff.method(based(o), 'delete'), url)) as Promise<T>;
}

export function post<T = unknown>(url: string, data: unknown, o: ApiClient = api): Promise<T> {
  return sendJSON<T>('post', url, data, o);
}

export function put<T = unknown>(url: string, data: unknown, o: ApiClient = api): Promise<T> {
  return sendJSON<T>('put', url, data, o);
}

function sendJSON<T>(m: string, url: string, data: unknown, o: ApiClient): Promise<T> {
  if (getApiBase() === '') return backendUnconnected<T>();
  return ff.fetchJSON<T>(
    ff.body(ff.method(ff.url(based(o), url), m), JSON.stringify(data)),
  ) as Promise<T>;
}
