const loopbackOriginPattern = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

function normalizeOrigin(origin: string): string {
  return origin.trim().toLowerCase().replace(/\/+$/, '');
}

function extraAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  for (const raw of [process.env.CORS_ALLOWED_ORIGINS, process.env.FRONTEND_URL]) {
    for (const part of (raw ?? '').split(',')) {
      const origin = normalizeOrigin(part);
      if (origin) origins.add(origin);
    }
  }
  return origins;
}

export function allowedCorsOriginList(): (string | RegExp)[] {
  return [loopbackOriginPattern, ...extraAllowedOrigins()];
}

export function isAllowedCorsOrigin(origin: string | undefined | null): boolean {
  if (!origin) return false;
  const normalized = normalizeOrigin(origin);
  return loopbackOriginPattern.test(normalized) || extraAllowedOrigins().has(normalized);
}

export function isLoopbackRemoteAddress(address: string | undefined | null): boolean {
  if (!address) return false;
  const normalized = address.toLowerCase().replace(/^::ffff:/, '');
  return normalized === '::1' || /^127(?:\.\d{1,3}){3}$/.test(normalized);
}
