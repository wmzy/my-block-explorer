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

export function resolveBundledClientDir(
  moduleUrl: string,
  cwd: string,
  exists: (path: string) => boolean = existsSync,
): string | null {
  return findClientDir(clientDirCandidates(moduleUrl, cwd), exists);
}
