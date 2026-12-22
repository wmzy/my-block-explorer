import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openApiDocument } from '@/routes/openapi';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];

type MountedRoute = { method: HttpMethod; path: string };

const ROUTE_RE = /\bapp\.(get|post|put|patch|delete)\(\s*(['"`])(\/[^'"`\n]*)\2/g;

const MOUNT_RE = /\bapp\.route\(\s*(['"`])(\/[^'"`\n]*)\1\s*,\s*([A-Za-z_$][\w$]*)\s*\)/g;

const IMPORT_RE = /import\s+([A-Za-z_$][\w$]*)\s+from\s+'\.\/routes\/([\w-]+)'/g;

const normalizePath = (path: string): string => path.replace(/:([A-Za-z_$][\w$]*)/g, '{$1}');

const extractRegistrations = (source: string): MountedRoute[] => {
  const routes: MountedRoute[] = [];
  for (const match of source.matchAll(ROUTE_RE)) {
    routes.push({ method: match[1] as HttpMethod, path: match[3] });
  }
  return routes;
};

const collectMountedRoutes = async (): Promise<MountedRoute[]> => {
  const apiAppSource = await readFile(join(process.cwd(), 'src/api-app.ts'), 'utf8');

  const moduleFiles = new Map<string, string>();
  for (const match of apiAppSource.matchAll(IMPORT_RE)) {
    moduleFiles.set(match[1], `src/routes/${match[2]}.ts`);
  }

  const mounted: MountedRoute[] = [...extractRegistrations(apiAppSource)];

  for (const match of apiAppSource.matchAll(MOUNT_RE)) {
    const prefix = match[2];
    const moduleName = match[3];
    const file = moduleFiles.get(moduleName);
    if (file === undefined) {
      throw new Error(
        `app.route('${prefix}', ${moduleName}) has no matching ./routes import in api-app.ts`,
      );
    }
    const source = await readFile(join(process.cwd(), file), 'utf8');
    for (const route of extractRegistrations(source)) {
      mounted.push({ method: route.method, path: `${prefix}${route.path}` });
    }
  }

  return mounted.map(({ method, path }) => ({ method, path: normalizePath(path) }));
};

const specOperations = (): Array<{ path: string; method: HttpMethod; description: string }> => {
  const found: Array<{ path: string; method: HttpMethod; description: string }> = [];
  for (const [path, item] of Object.entries(openApiDocument.paths)) {
    for (const method of HTTP_METHODS) {
      const op = item[method];
      if (op) found.push({ path, method, description: op.description });
    }
  }
  return found;
};

const specCandidates = (key: string): string[] =>
  openApiDocument.servers.map(server =>
    `${server.url.replace(/\/+$/, '')}${key}`,
  );

const comparable = (path: string): string => path.replace(/\/+$/, '');

const loadCoverage = async () => {
  const mounted = await collectMountedRoutes();
  const spec = specOperations();

  const isDocumented = (route: MountedRoute): boolean =>
    spec.some(
      op =>
        op.method === route.method &&
        specCandidates(op.path).some(c => comparable(c) === comparable(route.path)),
    );
  const isMounted = (op: { path: string; method: HttpMethod }): boolean =>
    mounted.some(
      route =>
        route.method === op.method &&
        specCandidates(op.path).some(c => comparable(c) === comparable(route.path)),
    );

  return {
    mounted,
    spec,
    missingInSpec: mounted.filter(route => !isDocumented(route)),
    staleInSpec: spec.filter(op => !isMounted(op)),
  };
};

describe('openapi route coverage', () => {
  it('extracts a plausible mounted surface (guards against regex rot)', async () => {
    const { mounted } = await loadCoverage();
    expect(mounted.length).toBeGreaterThanOrEqual(70);
    const keys = new Set(mounted.map(r => `${r.method} ${r.path}`));
    expect(keys.has('get /api/health')).toBe(true);
    expect(keys.has('get /api/openapi.json')).toBe(true);
    expect(keys.has('post /api/sql/query')).toBe(true);
    expect(keys.has('delete /api/chains/{chainId}/contracts/{address}/storage-layout/cache')).toBe(
      true,
    );
    expect(keys.has('post /debug/db/query')).toBe(true);
  });

  it('every mounted route has a spec entry', async () => {
    const { missingInSpec } = await loadCoverage();
    expect(
      missingInSpec.map(r => `${r.method.toUpperCase()} ${r.path}`),
      'mounted routes missing from src/routes/openapi.ts (add them or the spec lies by omission)',
    ).toEqual([]);
  });

  it('every spec entry corresponds to a real route declaration', async () => {
    const { staleInSpec } = await loadCoverage();
    expect(
      staleInSpec.map(op => `${op.method.toUpperCase()} ${op.path}`),
      'spec entries with no matching route in src/api-app.ts + src/routes/* (stale — remove them)',
    ).toEqual([]);
  });

  it('conditionally-mounted /debug paths carry the ENABLE_DEBUG_API annotation', async () => {
    const { spec } = await loadCoverage();
    const debugOps = spec.filter(op => specCandidates(op.path).some(p => p.startsWith('/debug')));
    expect(debugOps.length).toBeGreaterThanOrEqual(1);
    for (const op of debugOps) {
      expect(op.description, `${op.method} ${op.path}`).toContain('ENABLE_DEBUG_API=1');
    }
  });
});
