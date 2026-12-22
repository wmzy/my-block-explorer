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
    const cwd = process.cwd();
    const root = makeRoot();
    mkdirSync(join(root, 'custom'), { recursive: true });
    const databaseUrl = `duckdb://${join(root, 'custom', 'main.db')}`;
    vi.stubEnv('DATABASE_URL', databaseUrl);

    const preview = resolveServerUninstallTargets();
    const execute = resolveServerUninstallTargets({ cwd, databaseUrl });

    expect(pairs(preview)).toEqual(pairs(execute));
    expect(execute.map(target => target.kind).sort()).toEqual([
      'chains',
      'main-db',
      'main-db-wal',
      'solc-cache',
      'tmp-scratch',
    ]);
    const mainDb = execute.find(target => target.kind === 'main-db');
    expect(mainDb?.path).toBe(resolve(join(root, 'custom', 'main.db')));
    expect(execute.some(target => target.kind === 'data-dir')).toBe(false);
  });

  it('differs from the old preview call that omitted DATABASE_URL (the bug)', () => {
    const cwd = makeRoot();
    const databaseUrl = `duckdb://${join(cwd, 'custom', 'main.db')}`;
    vi.stubEnv('DATABASE_URL', databaseUrl);

    const oldPreview = resolveUninstallTargets({ cwd });
    const shared = resolveServerUninstallTargets({ cwd, databaseUrl });

    expect(oldPreview.some(target => target.kind === 'data-dir')).toBe(true);
    expect(oldPreview.some(target => target.path === dirname(join(cwd, 'custom', 'main.db')))).toBe(
      false,
    );
    expect(pairs(shared)).not.toEqual(pairs(oldPreview));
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
