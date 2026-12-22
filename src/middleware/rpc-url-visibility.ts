import type { Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { isAllowedCorsOrigin, isLoopbackRemoteAddress } from './cors-origins';

export function redactUrl(url: string): string {
  try {
    const { protocol, host } = new URL(url);
    return `${protocol}//${host}/…`;
  } catch {
    return '…';
  }
}

function isLoopbackRemote(c: Context): boolean {
  try {
    return isLoopbackRemoteAddress(getConnInfo(c).remote.address);
  } catch {
    return false;
  }
}

export function requestSeesFullUrl(c: Context): boolean {
  const origin = c.req.header('origin');
  return origin ? isAllowedCorsOrigin(origin) : isLoopbackRemote(c);
}
