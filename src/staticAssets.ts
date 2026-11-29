// Locates the built SPA that the CLI serves from the same process (the
// default startup shape): one origin for UI + API means no service
// discovery, no CORS pairing and no hosted-page → localhost request (which
// browsers block or gate behind a local-network permission).
//
// Candidate order covers both layouts:
//   - built package: <pkg>/dist/server/cli.js  → <pkg>/dist/client
//   - source (tsx):  <repo>/src/cli.ts         → <repo>/dist/client
//   - fallback:      <cwd>/dist/client (npm/pnpm may relocate the entry)
// A missing build is not an error: the CLI then runs API-only and opens
// FRONTEND_URL (or the hosted demo), exactly as before.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function clientDirCandidates(moduleUrl: string, cwd: string): string[] {
  const here: string | null = (() => {
    try {
      return fileURLToPath(new URL('.', moduleUrl));
    } catch {
      return null;
    }
  })();
  const candidates = [
    here === null ? null : resolve(here, '../client'),
    here === null ? null : resolve(here, '../dist/client'),
    resolve(cwd, 'dist/client'),
  ];
  return [...new Set(candidates.filter((candidate): candidate is string => candidate !== null))];
}

export function findClientDir(
  candidates: readonly string[],
  exists: (path: string) => boolean = existsSync,
): string | null {
  for (const dir of candidates) {
    if (exists(join(dir, 'index.html'))) return dir;
  }
  return null;
}

// One call site helper for the CLI entry (side-effect free otherwise, so
// the candidate logic is unit-testable without touching the file system).
export function resolveBundledClientDir(
  moduleUrl: string,
  cwd: string,
  exists: (path: string) => boolean = existsSync,
): string | null {
  return findClientDir(clientDirCandidates(moduleUrl, cwd), exists);
}
