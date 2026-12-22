import { logger } from 'hono/logger';
import pinoLogger from '../server/logger';

export const loggerMiddleware = logger((...rest) => {
  pinoLogger.info(rest.join(' '));
});
