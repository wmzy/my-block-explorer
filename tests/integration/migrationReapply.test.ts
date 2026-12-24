import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempDir = mkdtempSync(join(tmpdir(), 'be-migration-reapply-'));
const dbPath = join(tempDir, 'chain.db');
const MIGRATION_FILES = readdirSync('drizzle')
  .filter(f => f.endsWith('.sql'))
  .sort();
const MIGRATION_FILE_COUNT = MIGRATION_FILES.length;
const LAST_MIGRATION = MIGRATION_FILES.at(-1)?.replace(/\.sql$/, '');

const DROPPED_BY_0017 = [
  'access_history',
  'event_table_registry',
  'index_status',
  'user_preferences',
];

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const { createDuckDBAdapter } = await import('@/database/duckdb-postgres-adapter');

type Probe = {
  journal: Array<{ id: number; name: string | null }>;
  tables: string[];
  hasColumn: (table: string, column: string) => boolean;
  isNullable: (table: string, column: string) => boolean | undefined;
};

async function bootAndInspect(): Promise<Probe> {
  const adapter = createDuckDBAdapter(`duckdb://${dbPath}`);
  try {
    const duck = await adapter.getDuckDB();
    const conn = await duck.connect();
    try {
      const journal = (
        await conn.runAndReadAll('SELECT id, name FROM "drizzle"."__drizzle_migrations" ORDER BY id')
      ).getRowObjects() as Array<{ id: number; name: string | null }>;
      const tables = (
        await conn.runAndReadAll(
          'SELECT table_name FROM information_schema.tables WHERE table_schema = $1',
          ['main'],
        )
      ).getRowObjects() as Array<{ table_name: string }>;
      const columns = (
        await conn.runAndReadAll(
          'SELECT table_name, column_name, is_nullable FROM information_schema.columns WHERE table_schema = $1',
          ['main'],
        )
      ).getRowObjects() as Array<{ table_name: string; column_name: string; is_nullable: string }>;
      return {
        journal,
        tables: tables.map(r => r.table_name),
        hasColumn: (table, column) =>
          columns.some(r => r.table_name === table && r.column_name === column),
        isNullable: (table, column) =>
          columns.find(r => r.table_name === table && r.column_name === column)?.is_nullable ===
          'YES',
      };
    } finally {
      conn.disconnectSync();
    }
  } finally {
    await adapter.end();
  }
}

describe('adapter migration re-apply guard', () => {
  it('applies the full chain once and records a contiguous journal', async () => {
    const first = await bootAndInspect();
    expect(first.journal).toHaveLength(MIGRATION_FILE_COUNT);
    first.journal.forEach((row, index) => expect(row.id).toBe(index + 1));
    expect(new Set(first.journal.map(r => r.name)).size).toBe(MIGRATION_FILE_COUNT);

    expect(first.tables).toContain('provider_limits_by_kind');
    expect(first.tables).toContain('address_index_sources');
    expect(first.tables).not.toContain('provider_limits');
    expect(first.isNullable('address_labels', 'label')).toBe(true);
    expect(first.journal.at(-1)?.name).toBe(LAST_MIGRATION);
  });

  it('second boot of a fully-migrated db re-applies nothing', async () => {
    const second = await bootAndInspect();

    expect(second.journal).toHaveLength(MIGRATION_FILE_COUNT);
    second.journal.forEach((row, index) => expect(row.id).toBe(index + 1));
    for (const dropped of DROPPED_BY_0017) {
      expect(second.tables).not.toContain(dropped);
    }
  });

  it('third boot keeps the file stable and ALTER-added columns alive', async () => {
    const third = await bootAndInspect();
    expect(third.journal).toHaveLength(MIGRATION_FILE_COUNT);
    expect(third.hasColumn('contract_creation_info', 'creation_timestamp')).toBe(true);
  });
});
