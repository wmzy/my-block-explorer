import { cors } from 'hono/cors';
import { isAllowedCorsOrigin } from './cors-origins';

export const corsMiddleware = cors({
  origin: origin => {
    if (!origin) return null;
    return isAllowedCorsOrigin(origin) ? origin : null;
  },
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Admin-Token'],
  exposeHeaders: ['X-Response-Time', 'X-Data-Source', 'X-Chain-Name'],
  maxAge: 86400,
});
