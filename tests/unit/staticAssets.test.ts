import { describe, it, expect } from 'vitest';
import { join, resolve } from 'node:path';

import { clientDirCandidates, findClientDir } from '@/staticAssets';

const cwd = '/work/repo';

describe('bundled client resolution', () => {
  it('prefers the packaged dist/client next to dist/server', () => {
    const candidates = clientDirCandidates('file:///pkg/dist/server/cli.js', cwd);
    expect(candidates[0]).toBe(resolve('/pkg/dist/server', '../client'));
  });

  it('covers the source (tsx) layout and the cwd fallback', () => {
    const candidates = clientDirCandidates('file:///work/repo/src/cli.ts', cwd);
    expect(candidates).toContain(resolve('/work/repo/src', '../dist/client'));
    expect(candidates).toContain(join(cwd, 'dist/client'));
  });

  it('accepts only a directory that actually carries index.html', () => {
    const candidates = clientDirCandidates('file:///pkg/dist/server/cli.js', cwd);
    const present = new Set([join(candidates[0], 'index.html')]);
    const found = findClientDir(candidates, p => present.has(p));
    expect(found).toBe(candidates[0]);
  });

  it('returns null when no build exists (API-only fallback)', () => {
    expect(findClientDir(clientDirCandidates('file:///pkg/dist/server/cli.js', cwd), () => false)).toBeNull();
  });

  it('does not repeat identical candidates', () => {
    const candidates = clientDirCandidates('file:///work/repo/src/cli.ts', '/work/repo');
    expect(new Set(candidates).size).toBe(candidates.length);
  });
});
