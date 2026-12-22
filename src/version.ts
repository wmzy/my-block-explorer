import { createRequire } from 'node:module';

const nodeRequire = createRequire(import.meta.url);

let cached: string | undefined;

export function appVersion(): string {
  if (cached !== undefined) return cached;
  for (const candidate of ['../../package.json', '../package.json']) {
    try {
      const version: unknown = nodeRequire(candidate)?.version;
      if (typeof version === 'string' && version !== '') {
        cached = version;
        return cached;
      }
    } catch {
      // Candidate not present in this layout — try the next.
    }
  }
  cached = 'unknown';
  return cached;
}
