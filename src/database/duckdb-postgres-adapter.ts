import { DuckDBInstance } from '@duckdb/node-api';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { mkdir, unlink } from 'fs/promises';
import { existsSync } from 'fs';
import { type Sql } from 'postgres';
import { createLogger } from '../server/logger';

const logger = createLogger('duckdb-postgres-adapter');

/**
 * DuckDB's prepared statement API (runAndReadAll with params) does not support
 * the DEFAULT keyword mixed with parameterized values ($1, $2...) in INSERT.
 * Drizzle's PostgreSQL dialect always generates a bare `default` token in the
 * column list for unprovided columns that have .default() in the schema, so
 * those tokens must become NULL (all default columns are nullable here).
 *
 * The rewrite is scoped to INSERT statements ONLY, and within them to bare
 * tokens OUTSIDE single-quoted string literals and double-quoted identifiers:
 * a blanket regex would silently corrupt unrelated SQL such as
 * `WHERE label = 'default'` into `WHERE label = 'NULL'`.
 */
export function rewriteInsertDefaultTokens(sql: string): string {
  if (!/^\s*insert\b/i.test(sql)) return sql;

  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === '\'' || ch === '"') {
      // Consume the quoted region verbatim (SQL escapes a quote by doubling it)
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === ch) {
          if (sql[j + 1] === ch) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      out += sql.slice(i, Math.min(j + 1, sql.length));
      i = j + 1;
      continue;
    }
    // Unquoted run: rewrite bare default tokens up to the next quote char
    let j = i;
    while (j < sql.length && sql[j] !== '\'' && sql[j] !== '"') j++;
    out += sql.slice(i, j).replace(/\bdefault\b/gi, 'NULL');
    i = j;
  }
  return out;
}

// Unique-violation core (pg class 23505): the adapter's mapped `code`
// property when present, or the wrapped '[23505] …' message / the raw
// DuckDB constraint phrasing. Exported as the ONE row-dedup predicate —
// EventIndexingService classifies its per-row retry skips with this
// instead of a local twin.
export function isUniqueViolation(error: unknown): boolean {
  if (
    error !== null &&
    typeof error === 'object' &&
    (error as { code?: unknown }).code === '23505'
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /duplicate key|unique constraint|\[23505\]/i.test(message);
}

// Duplicate-class errors: DuckDB catalog conflicts ("Table with name x already
// exists") and PK/unique violations — the signature of losing a race against
// another process booting on the same fresh database. The unique-violation
// core above plus the catalog-race arms, which stay adapter-local because
// only the migration paths (CREATE TABLE races, journal insert races) need
// them. Deliberately excludes other constraint classes (not-null 23502,
// foreign-key 23503).
export function isDuplicateClassError(error: unknown): boolean {
  if (isUniqueViolation(error)) return true;
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /already exists|already have|primary key constraint/i.test(message);
}

// DuckDB's exclusive file lock is the single-writer guard. A second process
// (or the same process opening the file twice) fails BEFORE any WAL
// inspection; that failure must never be classified as WAL corruption —
// unlinking a live process's WAL would destroy its un-checkpointed writes on
// the next crash. See recoverWal/createInstance.
export function isDbLockConflict(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /conflicting lock|could not set lock|database is locked|lock on file/i.test(message);
}

/**
 * Migrations ship beside the package (`<pkg>/drizzle`), never relative to the
 * caller's working directory: `npx my-block-explorer` runs from arbitrary
 * cwds. Relative to this module `../../drizzle` resolves to `<repo>/drizzle`
 * from `src/database/duckdb-postgres-adapter.ts` (tsx dev / tests) and to
 * `<pkg>/drizzle` from the tsup bundle at `dist/server/*.js` (published
 * package, container `/app`). `options.migrationsFolder` still overrides it.
 *
 * Built with dirname+join on purpose: Vite statically rewrites
 * `new URL('<literal>', import.meta.url)` as an asset reference, so under
 * vitest that form resolves to a served URL and fileURLToPath throws
 * ERR_INVALID_URL_SCHEME.
 */
const defaultMigrationsFolder = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'drizzle',
);

/**
 * DuckDB-to-postgres adapter
 * Implements the core postgres interface on top of @duckdb/node-api (Neo) so Drizzle ORM can use it directly
 */
export class DuckDBPostgresAdapter {
  private instance: DuckDBInstance | null = null;
  private isInitialized = false;
  private isInitializing = false;
  private isFullInitializing = false;
  private isMigrating = false;
  private dbPath: string;
  // Resolves once the database's parent directory exists. A detached
  // mkdir in the constructor raced the first open (a fast connect could
  // still see ENOENT), so connect() awaits this before touching the file.
  private dataDirReady: Promise<void>;
  private checkpointTimer: ReturnType<typeof setInterval> | null = null;
  private static readonly CHECKPOINT_INTERVAL_MS = 60_000;

  constructor(connectionString: string) {
    // Parse the connection string and extract the database path
    this.dbPath = this.parseConnectionString(connectionString);

    // Create the parent directory OF THIS DATABASE, never a hardcoded
    // `data/` — DATABASE_URL may point anywhere (a throwaway
    // `duckdb:///tmp/smoke.db`, a custom absolute path), and the DuckDB
    // open fails with "Cannot open file ...: No such file or directory"
    // when an intermediate level is missing on a fresh install.
    // dirname() handles a relative path (the documented default
    // 'duckdb://data/blockchain.db') by returning a relative dir, which
    // mkdir resolves against cwd.
    this.dataDirReady = mkdir(dirname(this.dbPath), { recursive: true })
      .then(() => undefined)
      .catch(err => {
        logger.warn({ err, dir: dirname(this.dbPath) }, 'Failed to create database directory');
      });
  }

  private parseConnectionString(connectionString: string): string {
    // Supported format: duckdb://path/to/database.db
    if (connectionString.startsWith('duckdb://')) {
      return connectionString.replace('duckdb://', '');
    }
    // Default path
    return join(process.cwd(), 'data', 'blockchain.db');
  }

  private async connect(): Promise<void> {
    if (this.instance) return;

    if (this.isInitializing) {
      while (this.isInitializing) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      return;
    }

    this.isInitializing = true;
    try {
      // The directory must exist before the WAL recovery or the open
      // touches the file.
      await this.dataDirReady;
      await this.recoverWal();
      this.instance = await this.createInstance();
      await this.checkpointWal();
      await this.ensureTables();
    } catch (error) {
      this.instance = null;
      throw error;
    } finally {
      this.isInitializing = false;
    }
  }

  private async createInstance(): Promise<DuckDBInstance> {
    try {
      return await DuckDBInstance.create(this.dbPath);
    } catch (error) {
      const msg = (error as Error).message ?? '';
      // A lock conflict is not WAL corruption: another process owns the
      // database, and its WAL must survive untouched (see recoverWal).
      if (!isDbLockConflict(error) && (msg.includes('replaying WAL') || msg.includes('WAL file'))) {
        const walPath = `${this.dbPath}.wal`;
        logger.warn(
          { err: error, walPath },
          'WAL replay failed on instance creation, deleting WAL and retrying',
        );
        try {
          await unlink(walPath);
        } catch (unlinkError) {
          logger.warn({ err: unlinkError, walPath }, 'Failed to delete WAL during fallback');
        }
        return await DuckDBInstance.create(this.dbPath);
      }
      throw error;
    }
  }

  private async recoverWal(): Promise<void> {
    const walPath = `${this.dbPath}.wal`;
    if (existsSync(walPath)) {
      try {
        const testInstance = await DuckDBInstance.create(this.dbPath);
        const conn = await testInstance.connect();
        await conn.run('CHECKPOINT');
        conn.disconnectSync();
        testInstance.closeSync();
      } catch (error) {
        if (isDbLockConflict(error)) {
          logger.error(
            { err: error, walPath },
            'Database is locked by another process — refusing to touch the WAL (single writer)',
          );
          throw error;
        }
        logger.warn({ err: error, walPath }, 'WAL recovery failed, deleting corrupted WAL');
        try {
          await unlink(walPath);
        } catch (unlinkError) {
          logger.warn({ err: unlinkError, walPath }, 'Failed to delete corrupted WAL');
        }
      }
    }
  }

  private async checkpointWal(): Promise<void> {
    if (!this.instance) return;
    const conn = await this.instance.connect();
    try {
      await conn.run('CHECKPOINT');
    } catch (error) {
      logger.warn({ err: error }, 'Checkpoint failed');
    } finally {
      conn.disconnectSync();
    }
  }

  private async ensureTables(): Promise<void> {
    if (!this.instance) return;
    const conn = await this.instance.connect();
    try {
      await conn.run('CREATE SCHEMA IF NOT EXISTS "drizzle"');
      await conn.run(
        `CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
          id INTEGER PRIMARY KEY,
          name text,
          hash text NOT NULL,
          created_at bigint
        )`,
      );
      await conn.run(
        `ALTER TABLE "drizzle"."__drizzle_migrations" ADD COLUMN IF NOT EXISTS name text`,
      );
    } finally {
      conn.disconnectSync();
    }

    await this.migrate();
  }

  public async migrate(options: { migrationsFolder?: string } = {}): Promise<void> {
    if (this.isMigrating) {
      logger.info('Migration already in progress, skipping');
      return;
    }

    if (!this.instance) {
      await this.connect();
    }

    this.isMigrating = true;

    try {
      const migrationsDir = options.migrationsFolder ?? defaultMigrationsFolder;
      const fs = await import('fs');
      const path = await import('path');

      const files = fs
        .readdirSync(migrationsDir)
        .filter(f => f.endsWith('.sql'))
        .sort();

      for (const file of files) {
        const filePath = path.join(migrationsDir, file);
        const sql = fs.readFileSync(filePath, 'utf-8');
        const hash = await this.hashString(sql);
        const migrationName = file.replace('.sql', '');

        const existingRecord = await this.getMigrationRecord(migrationName);

        if (existingRecord) {
          if (existingRecord.hash !== hash) {
            throw new Error(
              `Migration ${migrationName} has dirty data: recorded hash ${existingRecord.hash} does not match current ${hash}. ` +
              `Migration file was modified after execution. Clean up __drizzle_migrations table and re-run.`,
            );
          }

          // A recorded migration with a matching hash is applied — skip
          // unconditionally. The previous "verify tables still exist, else
          // re-apply" branch was unsound: migrations that DROP tables a
          // LATER migration created (0017 dropped access_history etc.)
          // made the verifier report "tables missing" on every boot after
          // the drop applied, so each restart re-ran old migrations —
          // recreating dropped tables, duplicating journal rows, and
          // hard-failing on ALTER ... ADD COLUMN ("already exists"), which
          // aborted the remaining chain mid-boot. That was the recurring
          // "trashed journal / non-contiguous ids" incident of the
          // 2026-11-13/14 waves (mis-attributed to concurrent writers).
          // Half-applied migrations never get recorded (recording happens
          // only after every statement succeeds), so resume replay is the
          // unrecorded path below and needs no verification here.
          logger.info({ file, hash }, 'Migration already applied, skipping');
          continue;
        }

        const statements = this.parseMigration(sql);
        logger.info({ file, statements: statements.length }, 'Running migration');

        for (const statement of statements) {
          if (statement.trim()) {
            await this.runMigrationStatement(statement);
          }
        }

        await this.recordMigration(migrationName, hash);
        logger.info({ file }, 'Migration completed');
      }

      logger.info('Database migrations applied');
    } finally {
      this.isMigrating = false;
    }
  }

  private parseMigration(sql: string): string[] {
    return sql
      .split(/-->\s*statement-breakpoint/)
      .map(s => s.trim())
      .filter(Boolean);
  }

  private async hashString(str: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(str);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  private async getMigrationRecord(
    migrationName: string,
  ): Promise<{ name: string; hash: string } | null> {
    if (!this.instance) return null;
    const conn = await this.instance.connect();
    try {
      const result = await conn.runAndReadAll(
        'SELECT name, hash FROM "drizzle"."__drizzle_migrations" WHERE name = $1',
        [migrationName],
      );
      const rows = result.getRowObjects();
      return rows.length > 0
        ? { name: rows[0].name as string, hash: rows[0].hash as string }
        : null;
    } finally {
      conn.disconnectSync();
    }
  }

  private async recordMigration(migrationName: string, hash: string): Promise<void> {
    if (!this.instance) return;
    const conn = await this.instance.connect();
    try {
      // A concurrent process may have recorded this migration between the
      // loop's existence check and this INSERT: both sides mint MAX(id) + 1
      // from the same journal state and the loser's INSERT dies on the PK
      // (leaving the migration half-recorded). An identical existing row
      // means "the other process did it" — skip and move on.
      const winner = await this.getMigrationRecord(migrationName);
      if (winner?.hash === hash) {
        logger.info(
          { migrationName },
          'Migration already recorded by concurrent process, skipping journal insert',
        );
        return;
      }

      const result = await conn.runAndReadAll(
        'SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM "drizzle"."__drizzle_migrations"',
      );
      const nextId = result.getRowObjects()[0]?.next_id ?? 1;

      try {
        await conn.run(
          'INSERT INTO "drizzle"."__drizzle_migrations" (id, name, hash, created_at) VALUES ($1, $2, $3, $4)',
          [nextId, migrationName, hash, Date.now()],
        );
      } catch (error) {
        if (isDuplicateClassError(error)) {
          const raced = await this.getMigrationRecord(migrationName);
          if (raced?.hash === hash) {
            logger.info(
              { migrationName },
              'Migration journal insert lost a concurrent race, verified row present',
            );
            return;
          }
        }
        throw error;
      }
    } finally {
      conn.disconnectSync();
    }
  }

  private async verifyMigrationTables(sql: string): Promise<boolean> {
    if (!this.instance) return false;

    const tableNames = this.extractTableNames(sql);
    if (tableNames.length === 0) return true;

    const conn = await this.instance.connect();
    try {
      const result = await conn.runAndReadAll(
        'SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()',
      );
      const existingTables = new Set(
        result.getRowObjects().map((r: Record<string, unknown>) => r.table_name as string),
      );

      return tableNames.every(name => existingTables.has(name));
    } finally {
      conn.disconnectSync();
    }
  }

  private extractTableNames(sql: string): string[] {
    const names = new Set<string>();

    const createMatches = sql.matchAll(
      /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?(\w+)["`]?/gi,
    );
    for (const match of createMatches) {
      names.add(match[1].toLowerCase());
    }

    return Array.from(names);
  }

  // Runs one migration statement. Two processes can boot against the same
  // fresh database concurrently (the documented vite-bridge + standalone
  // server dev topology): the per-process isMigrating flag cannot help, so
  // the loser of a CREATE TABLE race sees a catalog 'already exists' error.
  // The same tolerance covers the resume replay of an UNRECORDED half-applied
  // migration (recording happens only after every statement succeeds, so a
  // crash mid-migration replays it from statement one): statements whose
  // object provably exists already are skipped — CREATE TABLE (table exists)
  // and ALTER TABLE ... ADD COLUMN (column exists). Everything else rethrows
  // unchanged.
  private async runMigrationStatement(statement: string): Promise<void> {
    const isCreateTable = /^\s*CREATE\s+TABLE/i.test(statement);
    const isAddColumn =
      /^\s*ALTER\s+TABLE/i.test(statement) && /\bADD\s+COLUMN\b/i.test(statement);
    try {
      await this.executeStatement(statement);
    } catch (error) {
      if (isDuplicateClassError(error)) {
        if (isCreateTable && (await this.verifyMigrationTables(statement))) {
          logger.info(
            { statement: statement.slice(0, 80) },
            'Migration table already created by concurrent process, skipping',
          );
          return;
        }
        if (isAddColumn && (await this.verifyMigrationColumn(statement))) {
          logger.info(
            { statement: statement.slice(0, 80) },
            'Migration column already added, skipping',
          );
          return;
        }
      }
      throw error;
    }
  }

  private async executeStatement(statement: string): Promise<void> {
    if (!this.instance) return;
    const conn = await this.instance.connect();
    try {
      await conn.run(statement);
    } catch (error) {
      logger.error({ err: error, statement }, 'Migration statement failed');
      throw error;
    } finally {
      conn.disconnectSync();
    }
  }

  /** True when the column the statement adds already exists in its table. */
  private async verifyMigrationColumn(statement: string): Promise<boolean> {
    if (!this.instance) return false;
    const match = statement.match(
      /^\s*ALTER\s+TABLE\s+["`]?(\w+)["`]?\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?(\w+)["`]?/i,
    );
    if (!match) return false;
    const [, tableName, columnName] = match;
    const conn = await this.instance.connect();
    try {
      const result = await conn.runAndReadAll(
        'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1',
        [tableName],
      );
      const existing = new Set(
        result.getRowObjects().map((r: Record<string, unknown>) => r.column_name as string),
      );
      return existing.has(columnName.toLowerCase());
    } finally {
      conn.disconnectSync();
    }
  }

  public async getDuckDB(): Promise<DuckDBInstance> {
    if (!this.instance) {
      await this.connect();
    }
    return this.instance!;
  }

  // Every query connection runs with session TZ pinned to UTC: DuckDB's
  // now() renders in the session timezone (system-local by default), so
  // datetime defaults written on a non-UTC machine would store LOCAL wall
  // time while JS-Date-bound params store UTC wall — mixed semantics no
  // reader can disambiguate. SET is session-scoped, hence per-connection.
  private async openSession(): Promise<Awaited<ReturnType<DuckDBInstance['connect']>>> {
    const conn = await this.instance!.connect();
    await conn.run('SET TimeZone=\'UTC\'');
    return conn;
  }

  // Internal query execution - shared logic
  private async executeQuery(
    queryText: string,
    queryParams: unknown[],
    connection?: Awaited<ReturnType<DuckDBInstance['connect']>>,
  ): Promise<Record<string, unknown>[]> {
    const conn = connection ?? (await this.openSession());
    const shouldDisconnect = !connection;

    try {
      const result =
        queryParams.length > 0
          ? await conn.runAndReadAll(
              queryText,
              queryParams as Parameters<typeof conn.runAndReadAll>[1],
            )
          : await conn.runAndReadAll(queryText);

      return this.adaptResult(result.getRowObjects());
    } finally {
      if (shouldDisconnect) {
        conn.disconnectSync();
      }
    }
  }

  // Implements postgres's core query interface
  async query(
    sql: string | TemplateStringsArray,
    ...params: unknown[]
  ): Promise<Record<string, unknown>[]> {
    if (!this.isInitialized) {
      await this.initialize();
    }

    if (!this.instance) {
      throw new Error('Database not initialized');
    }

    let queryText: string;
    let queryParams: unknown[];

    if (typeof sql === 'string') {
      queryText = sql;
      queryParams = params;
    } else {
      queryText = sql.join('?');
      queryParams = params;
    }

    // DuckDB's prepared statement API (runAndReadAll with params) does not support
    // the DEFAULT keyword mixed with parameterized values ($1, $2...) in INSERT.
    // Drizzle's PostgreSQL dialect always generates `default` for unprovided columns
    // that have .default() in the schema. Replace with NULL since all default columns
    // are nullable in our schema.
    if (/\bdefault\b/i.test(queryText)) {
      queryText = rewriteInsertDefaultTokens(queryText);
    }

    try {
      return await this.executeQuery(queryText, queryParams);
    } catch (error) {
      throw this.adaptError(error as Error);
    }
  }

  // Implements postgres's transaction interface
  async begin<T>(callback: (sql: TransactionSql) => Promise<T>): Promise<T> {
    // Same lazy init as query(): a transaction that is the first-ever DB
    // call must initialize, not throw "Database not initialized".
    if (!this.isInitialized) {
      await this.initialize();
    }

    if (!this.instance) {
      throw new Error('Database not initialized');
    }

    logger.info('DuckDB Transaction: BEGIN TRANSACTION');
    const connection = await this.openSession();
    let transactionActive = false;

    try {
      await connection.run('BEGIN TRANSACTION');
      transactionActive = true;
      logger.info('DuckDB Transaction: Transaction started');

      // Create the transaction SQL object on the same connection
      const transactionSql: TransactionSql = {
        query: async (sql: string, ...params: unknown[]) => {
          const queryText = /\bdefault\b/i.test(sql)
            ? rewriteInsertDefaultTokens(sql)
            : sql;
          return await this.executeQuery(queryText, params, connection);
        },
        unsafe: (query: string, params?: unknown[]) => {
          const queryText = /\bdefault\b/i.test(query)
            ? rewriteInsertDefaultTokens(query)
            : query;
          const queryPromise = (async () => {
            return await this.executeQuery(queryText, params ?? [], connection);
          })();
          return this.extendQueryPromise(queryPromise, query, params ?? []);
        },
      };

      const result = await callback(transactionSql);
      await connection.run('COMMIT');
      logger.info('DuckDB Transaction: COMMIT');
      transactionActive = false;
      return result;
    } catch (error) {
      logger.error({ err: error }, 'Transaction error');
      if (transactionActive) {
        try {
          await connection.run('ROLLBACK');
          logger.info('DuckDB Transaction: ROLLBACK');
        } catch (rollbackError) {
          logger.warn({ err: rollbackError }, 'Failed to rollback transaction');
        }
      }
      throw this.adaptError(error as Error);
    } finally {
      connection.disconnectSync();
    }
  }

  // Error adaptation - convert DuckDB errors to a PostgreSQL-compatible shape
  private adaptError(error: Error): Error & { code?: string } {
    const code = this.mapErrorCode(error.message);
    const adaptedError = new Error(`[${code}] ${error.message}`) as Error & {
      code?: string;
      cause?: unknown;
    };
    adaptedError.cause = error;
    adaptedError.code = code;
    return adaptedError;
  }

  private mapErrorCode(message: string): string {
    // Map DuckDB errors to PostgreSQL error codes
    if (message.includes('unique constraint')) return '23505';
    if (message.includes('not null constraint')) return '23502';
    if (message.includes('foreign key constraint')) return '23503';
    return '42000'; // default syntax error
  }

  // DuckDB renders datetime columns as strings in several shapes: naive
  // TIMESTAMP as 'YYYY-MM-DD HH:MM:SS[.ffffff]' (space-separated), and
  // TIMESTAMPTZ as ISO 'T'-form whose offset suffix is OMITTED when the
  // session timezone is UTC. ALL of them must become correctly-parsed
  // Dates here: drizzle's naive-datetime mapper appends '+0000' to
  // whatever string it receives, and for the offset-less forms V8's
  // lenient fallback then parses them as LOCAL time (an 8h skew on
  // UTC+8 machines). Offset-bearing inputs parse directly; everything
  // else is treated as UTC wall time (the project's documented
  // convention). The strict anchored shape keeps ordinary varchar
  // columns (names, notes, source text) untouched.
  private static readonly DATETIME_STRING =
    /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:?\d{2})?$/;

  private static readonly EXPLICIT_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/;

  // Result adaptation - convert DuckDB results to a PostgreSQL-compatible shape
  private adaptResult(result: Record<string, unknown>[]): Record<string, unknown>[] {
    return result.map((row: Record<string, unknown>) => {
      const adaptedRow: Record<string, unknown> = { ...row };
      for (const [key, value] of Object.entries(adaptedRow)) {
        if (typeof value === 'bigint') {
          adaptedRow[key] = value.toString();
        } else if (typeof value === 'string' && DuckDBPostgresAdapter.DATETIME_STRING.test(value)) {
          adaptedRow[key] = new Date(
            DuckDBPostgresAdapter.EXPLICIT_OFFSET.test(value)
              ? value
              : `${value.replace(' ', 'T')}Z`,
          );
        } else if (value && typeof value === 'object') {
          // Handle DuckDB HUGEINT (128-bit integer) returned by count(*)
          // HUGEINT is represented as { high: number, low: bigint } or similar
          const obj = value as Record<string, unknown>;
          if ('high' in obj && 'low' in obj) {
            // Convert HUGEINT to number (safe for counts up to 2^53 - 1)
            const low = typeof obj.low === 'bigint' ? obj.low : BigInt(obj.low as number);
            const high = typeof obj.high === 'number' ? BigInt(obj.high) : (obj.high as bigint);
            adaptedRow[key] = Number((high << 64n) + low);
          } else if ('micros' in obj) {
            // DuckDBTimestampValue (TIMESTAMP, µs precision): µs → ms.
            // The `'micros' in obj` check covers the class itself — the
            // installed @duckdb/node-api constructor assigns micros as an
            // own field — so no constructor.name fallback is needed.
            adaptedRow[key] = new Date(Number(obj.micros) / 1000);
          } else if ('millis' in obj) {
            // DuckDBTimestampMillisecondsValue (TIMESTAMP_MS — the type
            // drizzle's `timestamp(3)`/datetime migrations create): already
            // ms. Both classes carry ABSOLUTE UTC epochs, so the Date is
            // exact; left unconverted the raw object later coerces through
            // its naive string form and shifts by the machine TZ.
            adaptedRow[key] = new Date(Number(obj.millis));
          } else if ('seconds' in obj) {
            // DuckDBTimestampSecondsValue (TIMESTAMP_S)
            adaptedRow[key] = new Date(Number(obj.seconds) * 1000);
          }
        }
      }
      return adaptedRow;
    });
  }

  // Initialize the database
  private async initialize(): Promise<void> {
    if (this.isInitialized) return;

    if (this.isFullInitializing) {
      while (this.isFullInitializing) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      return;
    }

    this.isFullInitializing = true;
    try {
      await this.connect();
      this.isInitialized = true;
      this.startPeriodicCheckpoint();
    } catch (error) {
      this.isInitialized = false;
      throw error;
    } finally {
      this.isFullInitializing = false;
    }
  }

  // Implements postgres's connection management
  async end(): Promise<void> {
    this.stopPeriodicCheckpoint();
    if (this.instance) {
      try {
        const conn = await this.instance.connect();
        await conn.run('CHECKPOINT');
        conn.disconnectSync();
      } catch (error) {
        logger.warn({ err: error }, 'Final checkpoint failed');
      }
      this.instance.closeSync();
      this.instance = null;
    }
  }

  private startPeriodicCheckpoint(): void {
    if (this.checkpointTimer) return;
    this.checkpointTimer = setInterval(() => {
      this.checkpointWal().catch(err => logger.warn({ err }, 'Periodic checkpoint failed'));
    }, DuckDBPostgresAdapter.CHECKPOINT_INTERVAL_MS);
    // Allow the process to exit even if this timer is still running
    if (this.checkpointTimer.unref) {
      this.checkpointTimer.unref();
    }
  }

  private stopPeriodicCheckpoint(): void {
    if (this.checkpointTimer) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }
  }

  // Implements postgres's listener interface (optional)
  on(_event: string, _callback: (...args: unknown[]) => void): void {
    // DuckDB has no LISTEN/NOTIFY; an empty implementation is fine here
  }

  off(_event: string, _callback?: (...args: unknown[]) => void): void {
    // Empty implementation
  }

  // Extend the query Promise for postgres-js interface compatibility
  extendQueryPromise(
    queryPromise: Promise<Record<string, unknown>[]>,
    query: string,
    params: unknown[],
  ): Promise<Record<string, unknown>[]> & PostgresQueryExtensions {
    const extended = queryPromise as Promise<Record<string, unknown>[]> & PostgresQueryExtensions;
    extended.values = async () => (await queryPromise).map(row => Object.values(row));
    extended.raw = () => queryPromise;
    extended.execute = () => queryPromise;
    extended.cursor = () => ({ next: () => Promise.resolve({ done: true }) });
    extended.stream = () => queryPromise;
    extended.forEach = (callback: (row: Record<string, unknown>) => void) =>
      queryPromise.then(rows => rows.forEach(callback));
    extended.state = { status: 'ready' };
    extended.statement = { query, params };
    extended.signature = query;
    extended.cancel = () => {};
    extended.cancelled = false;
    extended.executed = false;
    extended.active = true;
    return extended;
  }
}

type TransactionSql = {
  query: (sql: string, ...params: unknown[]) => Promise<Record<string, unknown>[]>;
  unsafe: (
    query: string,
    params?: unknown[],
  ) => Promise<Record<string, unknown>[]> & PostgresQueryExtensions;
};

type PostgresQueryExtensions = {
  values: () => Promise<unknown[][]>;
  raw: () => Promise<Record<string, unknown>[]>;
  execute: () => Promise<Record<string, unknown>[]>;
  cursor: () => { next: () => Promise<{ done: boolean }> };
  stream: () => Promise<Record<string, unknown>[]>;
  forEach: (callback: (row: Record<string, unknown>) => void) => Promise<void>;
  state: { status: string };
  statement: { query: string; params: unknown[] };
  signature: string;
  cancel: () => void;
  cancelled: boolean;
  executed: boolean;
  active: boolean;
};

// Adapter factory that mimics how postgres is instantiated
export function createDuckDBAdapter(connectionString: string) {
  const adapter = new DuckDBPostgresAdapter(connectionString);

  type SqlFunction = (
    query: string | TemplateStringsArray,
    ...params: unknown[]
  ) => Promise<Record<string, unknown>[]>;

  const sql = (async (query: string | TemplateStringsArray, ...params: unknown[]) =>
    adapter.query(query, ...params)) as SqlFunction & {
      begin: typeof adapter.begin;
      transaction: typeof adapter.begin;
      end: typeof adapter.end;
      on: typeof adapter.on;
      off: typeof adapter.off;
      migrate: typeof adapter.migrate;
      unsafe: (
        query: string,
        params?: unknown[],
      ) => Promise<Record<string, unknown>[]> & PostgresQueryExtensions;
      options: {
        parsers: Record<string, unknown>;
        serializers: Record<string, unknown>;
        transform: Record<string, unknown>;
      };
      parameters: Record<string, unknown>;
      types: Record<string, unknown>;
      getDuckDB: typeof adapter.getDuckDB;
    };

  sql.begin = adapter.begin.bind(adapter);
  sql.transaction = adapter.begin.bind(adapter);
  sql.end = adapter.end.bind(adapter);
  sql.on = adapter.on.bind(adapter);
  sql.off = adapter.off.bind(adapter);
  sql.migrate = adapter.migrate.bind(adapter);

  sql.unsafe = (query: string, params?: unknown[]) => {
    const queryPromise = adapter.query(query, ...(params ?? []));
    return adapter.extendQueryPromise(queryPromise, query, params ?? []);
  };

  sql.options = {
    parsers: {},
    serializers: {},
    transform: {
      undefined: null,
    },
  };

  sql.parameters = {};
  sql.types = {};

  sql.getDuckDB = adapter.getDuckDB.bind(adapter);

  return sql as unknown as Sql & Pick<DuckDBPostgresAdapter, 'getDuckDB' | 'migrate'>;
}
