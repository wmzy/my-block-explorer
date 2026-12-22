import type { MiddlewareHandler } from 'hono';
import { createApiError } from '../util/api-error';
import { isLoopbackHost } from '../startupChecks';

const LOOPBACK_HOSTS = new Set(['localhost', '::1']);

function isLoopbackHostname(hostname: string): boolean {
  if (LOOPBACK_HOSTS.has(hostname)) return true;
  return /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

function hostHeaderName(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '') return null;
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    return end > 1 ? trimmed.slice(1, end) : null;
  }
  const colon = trimmed.indexOf(':');
  return colon === -1 ? trimmed : trimmed.slice(0, colon);
}

function configuredHostNames(env: NodeJS.ProcessEnv): { allowAny: boolean; names: Set<string> } {
  const names = new Set<string>();
  let allowAny = false;
  for (const raw of (env.ALLOWED_HOSTS ?? '').split(',')) {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === '') continue;
    if (trimmed === '*') {
      allowAny = true;
      continue;
    }
    const name = hostHeaderName(trimmed) ?? trimmed;
    if (name !== '') names.add(name);
  }
  const bind = env.HOST?.trim().toLowerCase();
  if (bind && bind !== '0.0.0.0' && bind !== '::' && bind !== '[::]') names.add(bind);
  return { allowAny, names };
}

export function isAllowedHost(
  hostHeader: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (hostHeader === undefined || hostHeader.trim() === '') return true;
  const hostname = hostHeaderName(hostHeader);
  if (hostname === null) return false;
  if (isLoopbackHostname(hostname)) return true;
  const { allowAny, names } = configuredHostNames(env);
  return allowAny || names.has(hostname);
}

export function isLoopbackBind(env: NodeJS.ProcessEnv = process.env): boolean {
  return isLoopbackHost(env.HOST);
}

export const hostGuard: MiddlewareHandler = async (c, next) => {
  const host = c.req.header('host');
  if (!isAllowedHost(host)) {
    return c.json(
      createApiError(
        403,
        'forbidden_host',
        `Host "${host ?? ''}" is not allowed — open the explorer via ` +
        'localhost/127.0.0.1 or list this hostname in ALLOWED_HOSTS.',
      ),
      403,
    );
  }
  await next();
};
