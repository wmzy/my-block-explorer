// Host allowlist: the DNS-rebinding guard for a local explorer.
//
// A malicious page can point its own hostname at 127.0.0.1 (DNS rebinding)
// and then send same-origin requests WITHOUT an Origin header, so neither
// CORS nor rejectCrossSiteWrites sees a foreign origin. The Host header is
// the one remaining signal that still carries the attacker's hostname, so a
// Host outside the allowlist is rejected outright.
//
// Allowed hostnames: localhost, any 127.x, ::1; the literal HOST bind value
// (unless it is a wildcard address); and ALLOWED_HOSTS extras (comma
// separated, ports tolerated). ALLOWED_HOSTS=* disables the check — an
// explicit operator choice for reverse-proxy deployments. A request with no
// Host header is allowed: browsers always send one, while embedders/tests
// calling app.fetch() may not.
//
// Dependency-light on purpose (it rides the api-app import graph and is
// imported by server.ts for the rate-limit posture): only the error
// envelope helper.
import type { MiddlewareHandler } from 'hono';
import { createApiError } from '../util/api-error';

const LOOPBACK_HOSTS = new Set(['localhost', '::1']);

function isLoopbackHostname(hostname: string): boolean {
  if (LOOPBACK_HOSTS.has(hostname)) return true;
  return /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

/** Hostname half of a Host header ("[::1]:8201" → "::1", "x:80" → "x"). */
export function hostHeaderName(raw: string): string | null {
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
    // Ports are meaningless for the allowlist; tolerate them in config.
    const name = hostHeaderName(trimmed) ?? trimmed;
    if (name !== '') names.add(name);
  }
  const bind = env.HOST?.trim().toLowerCase();
  // Wildcard binds are not usable Host values; explicit names/addresses are.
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

/**
 * Posture reader shared with the rate-limit policy: true when a
 * non-loopback Host can reach this API (i.e. the instance is exposed).
 */
export function allowsNonLoopbackHost(env: NodeJS.ProcessEnv = process.env): boolean {
  const { allowAny, names } = configuredHostNames(env);
  if (allowAny) return true;
  for (const name of names) {
    if (!isLoopbackHostname(name)) return true;
  }
  return false;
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
