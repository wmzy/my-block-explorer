// Uninstall target resolution has exactly ONE entry point now. This file
// pins the bug that motivated it: POST /api/ops/uninstall's preview called
// the pure resolver without DATABASE_URL, so a deployment whose main
// database lived outside `<cwd>/data` previewed "remove <cwd>/data" while
// the executor — which DID pass DATABASE_URL — deleted a different set of
// paths. The dialog could describe one set and the erase remove another.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { resolveServerUninstallTargets, resolveUninstallTargets } from '@/uninstall';

const roots: string[] = [];

const makeRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'uninstall-parity-'));
  roots.push(root);
  return root;
};

const pairs = (targets: ReturnType<typeof resolveUninstallTargets>): [string, string][] =>
  targets.map(target => [target.kind, target.path]);

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('resolveServerUninstallTargets — preview/execute parity', () => {
  it('resolves the executed targets for the argument-less preview', () => {
    // The argument-less call uses this process's real cwd; the execute path
    // gets the same values injected by createServer.
    const cwd = process.cwd();
    const root = makeRoot();
    mkdirSync(join(root, 'custom'), { recursive: true });
    const databaseUrl = `duckdb://${join(root, 'custom', 'main.db')}`;
    vi.stubEnv('DATABASE_URL', databaseUrl);

    // The preview route's call: no arguments (this process's cwd +
    // DATABASE_URL).
    const preview = resolveServerUninstallTargets();
    // Self-destruct's call: the values createServer injects.
    const execute = resolveServerUninstallTargets({ cwd, databaseUrl });

    expect(pairs(preview)).toEqual(pairs(execute));
    expect(execute.map(target => target.kind).sort()).toEqual([
      'chains',
      'main-db',
      'main-db-wal',
      'solc-cache',
      'tmp-scratch',
    ]);
    // The main-db target is the CONFIGURED file, not the default layout.
    const mainDb = execute.find(target => target.kind === 'main-db');
    expect(mainDb?.path).toBe(resolve(join(root, 'custom', 'main.db')));
    expect(execute.some(target => target.kind === 'data-dir')).toBe(false);
  });

  it('differs from the old preview call that omitted DATABASE_URL (the bug)', () => {
    const cwd = makeRoot();
    const databaseUrl = `duckdb://${join(cwd, 'custom', 'main.db')}`;
    vi.stubEnv('DATABASE_URL', databaseUrl);

    // The pre-fix preview resolution: cwd only, DATABASE_URL dropped.
    const oldPreview = resolveUninstallTargets({ cwd });
    const shared = resolveServerUninstallTargets({ cwd, databaseUrl });

    // The old call thought the whole default data/ dir would go while the
    // executor removed the configured database — a preview that lied.
    expect(oldPreview.some(target => target.kind === 'data-dir')).toBe(true);
    expect(oldPreview.some(target => target.path === dirname(join(cwd, 'custom', 'main.db')))).toBe(
      false,
    );
    expect(pairs(shared)).not.toEqual(pairs(oldPreview));
    // Stable across calls: what the preview lists is what the erase resolves.
    expect(resolveServerUninstallTargets({ cwd, databaseUrl })).toEqual(shared);
  });

  it('defaults cwd and databaseUrl to this process, never another source', () => {
    vi.stubEnv('DATABASE_URL', 'duckdb://data/blockchain.db');

    expect(resolveServerUninstallTargets()).toEqual(
      resolveServerUninstallTargets({
        cwd: process.cwd(),
        databaseUrl: process.env.DATABASE_URL,
      }),
    );
    expect(resolveServerUninstallTargets()[0]?.kind).toBe('data-dir');
  });
});
