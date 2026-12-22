import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, mkdirSync, symlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { createDuckDBAdapter } from '@/database/duckdb-postgres-adapter';

const created: string[] = [];

const tempRoot = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'adapter-dirs-'));
  created.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('createDuckDBAdapter creates the parent directory of its own path', () => {
  it('opens a database in a two-level nested path that does not exist yet', async () => {
    const root = tempRoot();
    const dbPath = join(root, 'data', 'chains', 'mainnet', 'ethereum-1.db');

    const adapter = createDuckDBAdapter(`duckdb://${dbPath}`);
    try {
      await adapter.unsafe('CREATE TABLE t (id INTEGER)');
      await adapter.unsafe('INSERT INTO t VALUES (1)');

      const rows = (await adapter.unsafe('SELECT * FROM t')) as unknown[];
      expect(rows).toHaveLength(1);
      expect(existsSync(dbPath)).toBe(true);
    } finally {
      await adapter.end();
    }
  });

  it('creates every missing level, not just the first', async () => {
    const root = tempRoot();
    const dbPath = join(root, 'a', 'b', 'c', 'deep.db');

    const adapter = createDuckDBAdapter(`duckdb://${dbPath}`);
    try {
      await adapter.unsafe('SELECT 1');
      expect(existsSync(join(root, 'a', 'b', 'c'))).toBe(true);
    } finally {
      await adapter.end();
    }
  });

  it('still works for the single-level default path (no regression)', async () => {
    const root = tempRoot();
    const dbPath = join(root, 'blockchain.db');

    const adapter = createDuckDBAdapter(`duckdb://${dbPath}`);
    try {
      await adapter.unsafe('CREATE TABLE t (id INTEGER)');
      expect((await adapter.unsafe('SELECT * FROM t')) as unknown[]).toHaveLength(0);
    } finally {
      await adapter.end();
    }
  });

  it('creates the parent of a relative connection string resolved against cwd', async () => {
    const root = tempRoot();
    const previousCwd = process.cwd();
    const workDir = join(root, 'work');
    mkdirSync(workDir, { recursive: true });
    symlinkSync(join(process.cwd(), 'drizzle'), join(workDir, 'drizzle'), 'dir');
    process.chdir(workDir);
    try {
      const adapter = createDuckDBAdapter('duckdb://data/blockchain.db');
      try {
        await adapter.unsafe('CREATE TABLE t (id INTEGER)');
        expect(existsSync(join(workDir, 'data'))).toBe(true);
      } finally {
        await adapter.end();
      }
    } finally {
      process.chdir(previousCwd);
    }
  });
});
