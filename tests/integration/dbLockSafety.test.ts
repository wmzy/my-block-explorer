// Single-writer invariant: a second OPENER (another process) must FAIL
// without touching the live process's WAL. recoverWal used to unlink the
// WAL on ANY open error, which turned the documented "two servers on one
// file" mistake into silent data loss (un-checkpointed writes gone on the
// next crash).
//
// DuckDB allows a second instance on the same file WITHIN one process, so
// the lock holder must be a real child process — that is also exactly the
// failure mode this guards (pnpm dev + dev:server).
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { createDuckDBAdapter } from '@/database/duckdb-postgres-adapter';

const HOLDER_SCRIPT = `
import { DuckDBInstance } from '@duckdb/node-api';
const dbPath = process.env.LOCK_DB_PATH;
const instance = await DuckDBInstance.create(dbPath);
const conn = await instance.connect();
await conn.run('CREATE TABLE lock_probe (x INTEGER)');
await conn.run('INSERT INTO lock_probe VALUES (1)');
console.log('ready');
setInterval(() => {}, 1000);
`;

let dir: string | null = null;
let holder: ChildProcess | null = null;

afterEach(async () => {
  if (holder !== null && holder.exitCode === null) {
    holder.kill('SIGKILL');
    await new Promise<void>(resolve => holder?.once('exit', () => resolve()));
  }
  holder = null;
  if (dir !== null) await rm(dir, { recursive: true, force: true });
  dir = null;
});

function waitForReady(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('lock holder did not become ready')), 15_000);
    let buffer = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      if (buffer.includes('ready')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`lock holder exited early (${String(code)}): ${buffer}`));
    });
  });
}

describe('single-writer lock safety', () => {
  it('refuses to delete the WAL of a database another process holds', async () => {
    dir = await mkdtemp(join(tmpdir(), 'be-lock-safety-'));
    const dbPath = join(dir, 'db.db');
    const walPath = `${dbPath}.wal`;

    holder = spawn(process.execPath, ['--input-type=module', '-e', HOLDER_SCRIPT], {
      cwd: process.cwd(),
      env: { ...process.env, LOCK_DB_PATH: dbPath },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForReady(holder);

    // A WAL next to a live database: recovery must never unlink it. (The
    // throwaway DB may already have one; a synthetic file guarantees the
    // regression path is exercised either way.)
    if (!existsSync(walPath)) await writeFile(walPath, 'lock-safety-probe');

    const sql = createDuckDBAdapter(`duckdb://${dbPath}`);
    await expect(sql('SELECT 1')).rejects.toThrow(/lock/i);

    // The regression: the old catch unlinked this file as "corrupted".
    expect(existsSync(walPath)).toBe(true);
  });
});
