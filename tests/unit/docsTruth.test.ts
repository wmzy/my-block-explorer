import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { routes } from '@/views';

const read = (relative: string): Promise<string> =>
  readFile(join(process.cwd(), relative), 'utf8');

const routePaths = ((routes.children ?? []) as Array<{ path?: string }>)
  .map(route => route.path)
  .filter((path): path is string => path !== undefined);

const mentions = (doc: string, path: string): boolean => {
  if (doc.includes(`\`${path}\``)) return true;
  if (!path.startsWith('/chain/:chainId')) return false;
  const suffix = path.slice('/chain/:chainId'.length);
  return suffix === '' || doc.includes(`\`${suffix}\``);
};

describe('docs truth', () => {
  it('lists every shipped route in docs/ARCHITECTURE.md', async () => {
    const doc = await read('docs/ARCHITECTURE.md');
    for (const path of routePaths) {
      expect(mentions(doc, path), `docs/ARCHITECTURE.md omits route ${path}`).toBe(true);
    }
  });

  it('does not describe the removed in-process dev bridge', async () => {
    const doc = await read('docs/ARCHITECTURE.md');
    expect(doc).not.toMatch(/Hono app bridged|bridged in-process|in-process Hono/i);
    expect(doc).toMatch(/proxied|server\.proxy/i);
  });

  it('keeps the README job-concurrency claim matching the implementation', async () => {
    const readme = await read('README.md');
    expect(readme).not.toMatch(/one serial job per range/i);
    expect(readme).toMatch(/two concurrent\s+range walks/i);
  });
});
