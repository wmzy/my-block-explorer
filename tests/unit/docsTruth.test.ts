import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

import { routes } from '@/views';

const ROOT = process.cwd();

const read = (path: string): Promise<string> => readFile(join(ROOT, path), 'utf8');

const routePaths = ((routes.children ?? []) as Array<{ path?: string }>)
  .map(route => route.path)
  .filter((path): path is string => path !== undefined);

const mentions = (doc: string, path: string): boolean => {
  if (doc.includes(`\`${path}\``)) return true;
  if (!path.startsWith('/chain/:chainId')) return false;
  const suffix = path.slice('/chain/:chainId'.length);
  return suffix === '' || doc.includes(`\`${suffix}\``);
};

// ---------------------------------------------------------------------------
// Route declarations exactly as the code states them (src/routes/*.ts,
// src/api-app.ts). The same static read drives the API.md, SECURITY.md and
// rate-limit checks below, so the docs cannot drift from the mounts.

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Tier = 'open' | 'opt-in' | 'fail-closed';

type RouteDecl = {
  method: Method;
  /** Path literal of the declaration (relative to the module's mount). */
  path: string;
  /** Mount prefix + path, query string removed. */
  fullPath: string;
  /** Text between the path literal and the handler arrow: the middleware list. */
  middleware: string;
  tier: Tier;
};

type GateUse = { pattern: string; gate: 'requireAdminToken' | 'requireAdminTokenIfConfigured' };

const mountPrefix = (file: string): string =>
  file.endsWith('debug.ts') ? '/debug' : file === 'src/api-app.ts' ? '' : '/api';

const normalizePath = (path: string): string =>
  path
    .split('?')[0]
    .replace(/:[A-Za-z_]+/g, '*')
    .split('/')
    .filter(Boolean)
    .join('/');

const routeKey = (route: { method: Method; fullPath: string }): string =>
  `${route.method} ${normalizePath(route.fullPath)}`;

/** Index of the `=>` that opens the route handler: the first arrow at argument depth 1. */
function handlerArrow(source: string, openParen: number): number {
  let depth = 0;
  for (let i = openParen; i < source.length - 1; i++) {
    const ch = source[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === '=' && source[i + 1] === '>' && depth === 1) return i;
  }
  return -1;
}

function scanRoutes(source: string, file: string, gates: GateUse[]): RouteDecl[] {
  const pattern = /\bapp\.(get|post|put|patch|delete)\(/g;
  const starts: Array<{ index: number; open: number; method: Method; path: string; literal: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const open = match.index + match[0].length - 1;
    const literal = /^(\s*)'([^']+)'/.exec(source.slice(open + 1));
    if (!literal) continue;
    const method = match[0].slice(4, -1).toUpperCase() as Method;
    starts.push({ index: match.index, open, method, path: literal[2], literal: literal[0].length });
    pattern.lastIndex = open + 1 + literal[0].length;
  }
  return starts.map(start => {
    const arrow = handlerArrow(source, start.open);
    const middleware = arrow === -1 ? '' : source.slice(start.open + 1 + start.literal, arrow);
    const route: RouteDecl = {
      method: start.method,
      path: start.path,
      fullPath: mountPrefix(file) + start.path.split('?')[0],
      middleware,
      tier: 'open',
    };
    route.tier = tierOf(route, gates);
    return route;
  });
}

/** Routes whose admin check lives in the handler and answers in its own envelope (no 403). */
const HANDLER_GATED = new Set(['POST /chains/:chainId/etherscan']);

function tierOf(route: RouteDecl, gates: GateUse[]): Tier {
  let tier: Tier = 'open';
  if (/\brequireAdminToken\b/.test(route.middleware)) tier = 'fail-closed';
  else if (/\brequireAdminTokenIfConfigured\b/.test(route.middleware)) tier = 'opt-in';
  for (const { pattern, gate } of gates) {
    const base = pattern.replace(/\/\*$/, '');
    if (route.path !== base && !route.path.startsWith(`${base}/`)) continue;
    tier = gate === 'requireAdminToken' ? 'fail-closed' : tier === 'fail-closed' ? tier : 'opt-in';
  }
  if (tier === 'open' && HANDLER_GATED.has(`${route.method} ${route.path}`)) tier = 'opt-in';
  return tier;
}

const GATE_USE = /\bapp\.use\(\s*'([^']+)'\s*,\s*(requireAdminToken(?:IfConfigured)?)\s*\)/g;

async function routeFiles(): Promise<string[]> {
  const modules = (await readdir(join(ROOT, 'src/routes')))
    .filter(name => name.endsWith('.ts'))
    .map(name => `src/routes/${name}`);
  return ['src/api-app.ts', ...modules];
}

async function loadRouteDecls(): Promise<RouteDecl[]> {
  const decls: RouteDecl[] = [];
  for (const file of await routeFiles()) {
    const source = await read(file);
    const gates: GateUse[] = [...source.matchAll(GATE_USE)].map(m => ({
      pattern: m[1],
      gate: m[2] as GateUse['gate'],
    }));
    decls.push(...scanRoutes(source, file, gates));
  }
  return decls;
}

// ---------------------------------------------------------------------------
// Markdown helpers

const slugify = (heading: string): string =>
  heading
    .toLowerCase()
    .replace(/`/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'data', 'test-results', 'coverage']);

async function walk(dir: string, keep: (path: string) => boolean, skipDirs = SKIP_DIRS): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) out.push(...(await walk(path, keep, skipDirs)));
    } else if (keep(path)) {
      out.push(path);
    }
  }
  return out;
}

const headingSlugs = new Map<string, Promise<Set<string>>>();

function slugsOf(file: string): Promise<Set<string>> {
  let pending = headingSlugs.get(file);
  if (!pending) {
    pending = readFile(file, 'utf8').then(text => {
      const slugs = new Set<string>();
      const seen = new Map<string, number>();
      let fenced = false;
      for (const line of text.split('\n')) {
        if (/^\s*```/.test(line)) {
          fenced = !fenced;
          continue;
        }
        if (fenced) continue;
        const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
        if (!heading) continue;
        const base = slugify(heading[1]);
        const count = seen.get(base) ?? 0;
        slugs.add(count === 0 ? base : `${base}-${count}`);
        seen.set(base, count + 1);
      }
      return slugs;
    });
    headingSlugs.set(file, pending);
  }
  return pending;
}

const show = (path: string): string => relative(ROOT, path);

// ---------------------------------------------------------------------------

describe('docs truth', () => {
  it('lists every shipped route in docs/ARCHITECTURE.md', async () => {
    const doc = await read('docs/ARCHITECTURE.md');
    for (const path of routePaths) {
      expect(mentions(doc, path), `docs/ARCHITECTURE.md omits route ${path}`).toBe(true);
    }
  });

  it('does not describe the removed in-process dev bridge', async () => {
    const doc = await read('docs/ARCHITECTURE.md');
    expect(doc).not.toMatch(/Hono app bridged|bridged-in-process|in-process Hono/i);
    expect(doc).toMatch(/proxied|server\.proxy/i);
  });

  it('keeps the job-concurrency claim matching the implementation', async () => {
    const [readme, architecture, rangeWalk] = await Promise.all([
      read('README.md'),
      read('docs/ARCHITECTURE.md'),
      read('src/services/eventIndexing/rangeWalk.ts'),
    ]);
    const declared = /MAX_CONCURRENT_RANGE_JOBS\s*=\s*(\d+)/.exec(rangeWalk)?.[1];
    expect(declared).toBeDefined();
    for (const doc of [readme, architecture]) {
      expect(doc).not.toMatch(/one serial job per range/i);
      expect(doc).toMatch(new RegExp(`${Number(declared) === 2 ? 'two' : declared} concurrent\\s+range walks`, 'i'));
    }
  });

  it('gives every API route a heading in docs/API.md and documents no route that does not exist', async () => {
    const [decls, api] = await Promise.all([loadRouteDecls(), read('docs/API.md')]);
    const codeKeys = new Set(decls.map(routeKey));
    const documented = new Set<string>();
    for (const entry of apiEntries(api)) {
      const key = routeKey({ method: entry.method, fullPath: entry.path });
      expect(codeKeys.has(key), `docs/API.md documents ${entry.method} ${entry.path}; no route file declares it`).toBe(true);
      expect(entry.notes, `docs/API.md: ${entry.method} ${entry.path} has no description`).not.toBe('');
      documented.add(key);
    }
    for (const route of decls) {
      expect(documented.has(routeKey(route)), `docs/API.md has no heading for ${route.method} ${route.fullPath}`).toBe(true);
    }
  });

  it('marks every docs/API.md route with the admin tier the code gives it', async () => {
    const [decls, api] = await Promise.all([loadRouteDecls(), read('docs/API.md')]);
    const tiers = new Map(decls.map(route => [routeKey(route), route.tier]));
    for (const entry of apiEntries(api)) {
      const key = routeKey({ method: entry.method, fullPath: entry.path });
      const tier = tiers.get(key);
      const marked = `${entry.notes.includes(OPT_IN_MARK) ? 'opt-in' : ''}${entry.notes.includes(FAIL_CLOSED_MARK) ? 'fail-closed' : ''}` || 'open';
      expect(marked, `${entry.method} ${entry.path}`).toBe(tier);
    }
  });

  it('keeps the Etherscan handler-level admin gate the API.md marks claim', async () => {
    // `POST …/etherscan` is gated inside its handler (Etherscan envelope, not a 403);
    // if that check disappears, HANDLER_GATED above is wrong.
    expect(await read('src/routes/etherscan.ts')).toMatch(/adminTokenMatches\(/);
  });

  it('lists exactly the gated routes under their tier in docs/SECURITY.md', async () => {
    const [decls, doc] = await Promise.all([loadRouteDecls(), read('docs/SECURITY.md')]);
    const codeKeys = new Set(decls.map(routeKey));
    const listed: Record<'fail-closed' | 'opt-in', Set<string>> = { 'fail-closed': new Set(), 'opt-in': new Set() };
    for (const section of doc.split(/^#{2,3} /m)) {
      const title = section.slice(0, section.indexOf('\n'));
      const tier = /^Fail-closed routes/.test(title) ? 'fail-closed' : /^Opt-in routes/.test(title) ? 'opt-in' : null;
      if (!tier) continue;
      for (const m of section.matchAll(/`(GET|POST|PUT|PATCH|DELETE) (\/[^`]+)`/g)) {
        const key = routeKey({ method: m[1] as Method, fullPath: m[2] });
        expect(codeKeys.has(key), `docs/SECURITY.md lists ${m[1]} ${m[2]}; no route file declares it`).toBe(true);
        listed[tier].add(key);
      }
    }
    for (const route of decls) {
      const key = routeKey(route);
      for (const tier of ['fail-closed', 'opt-in'] as const) {
        expect(listed[tier].has(key), `${route.method} ${route.fullPath} is ${route.tier} in code`).toBe(route.tier === tier);
      }
    }
  });

  it('lists every rate-limit bucket in docs/API.md with the numbers the code declares', async () => {
    const buckets = new Map<string, string>();
    for (const file of await routeFiles()) {
      for (const m of (await read(file)).matchAll(/createRateLimiter\(\{([\s\S]*?)\}\)/g)) {
        const name = /\bname:\s*'([\w-]+)'/.exec(m[1])?.[1];
        const perMinute = /\brequestsPerMinute:\s*(\d+)/.exec(m[1])?.[1];
        const burst = /\bburst:\s*(\d+)/.exec(m[1])?.[1];
        if (!name || !perMinute || !burst) throw new Error(`${file}: unparsable createRateLimiter config`);
        const value = `${perMinute} · ${burst}`;
        expect(buckets.get(name) ?? value, `${file}: bucket ${name} declared twice with different numbers`).toBe(value);
        buckets.set(name, value);
      }
    }
    const documented = new Map(
      [...(await read('docs/API.md')).matchAll(/^\| `([\w-]+)`\s*\| (\d+) · (\d+)\s*\|/gm)].map(m => [m[1], `${m[2]} · ${m[3]}`]),
    );
    expect(documented).toEqual(buckets);
  });

  it('documents every registered MCP tool in docs/MCP.md, and nothing else', async () => {
    const registered = new Set<string>();
    for (const name of (await readdir(join(ROOT, 'src/mcp'))).filter(entry => entry.endsWith('.ts'))) {
      for (const m of (await read(`src/mcp/${name}`)).matchAll(/\bregisterTool\(\s*'([a-z_]+)'/g)) registered.add(m[1]);
    }
    const documented = new Set([...(await read('docs/MCP.md')).matchAll(/^\| `([a-z_]+)`\s*\|/gm)].map(m => m[1]));
    expect(registered.size).toBeGreaterThan(0);
    expect(documented).toEqual(registered);
  });

  it('documents every environment variable the code reads in the README table, and only those', async () => {
    const sources = [
      ...(await walk(join(ROOT, 'src'), path => /\.tsx?$/.test(path) && !/\.test\.|__tests__/.test(path))),
      join(ROOT, 'vite.config.ts'),
      ...(await readdir(join(ROOT, 'scripts')))
        .filter(name => name.endsWith('.mjs'))
        .map(name => join(ROOT, 'scripts', name)),
    ];
    const readVars = new Set<string>();
    for (const file of sources) {
      const source = await readFile(file, 'utf8');
      for (const m of source.matchAll(/\bprocess\.env\.([A-Z][A-Z0-9_]*)/g)) readVars.add(m[1]);
      for (const m of source.matchAll(/(?<!\.)\benv\.([A-Z][A-Z0-9_]*)/g)) readVars.add(m[1]);
    }
    const readme = await read('README.md');
    const table = readme.slice(readme.indexOf('\n## Configuration'), readme.indexOf('\n## Security'));
    const documented = new Set<string>();
    for (const row of table.matchAll(/^\| ([^|]+?)\s*\|/gm)) {
      for (const name of row[1].matchAll(/`([A-Z][A-Z0-9_]*)`/g)) documented.add(name[1]);
    }
    expect(documented).toEqual(readVars);
  });

  it('keeps every internal link and anchor resolvable', async () => {
    const files = await walk(ROOT, path => path.endsWith('.md'));
    const broken: string[] = [];
    for (const file of files) {
      const text = (await readFile(file, 'utf8')).replace(/^```.*?^```/gms, '');
      for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = m[1];
        if (/^(https?:|mailto:)/.test(target)) continue;
        const [pathPart, anchor] = target.split('#');
        const resolved = pathPart === '' ? file : resolve(dirname(file), decodeURIComponent(pathPart));
        if (!existsSync(resolved)) {
          broken.push(`${show(file)} → ${target} (missing file)`);
          continue;
        }
        if (anchor && resolved.endsWith('.md') && !(await slugsOf(resolved)).has(decodeURIComponent(anchor))) {
          broken.push(`${show(file)} → ${target} (missing anchor)`);
        }
      }
    }
    expect(files.length).toBeGreaterThan(10);
    expect(broken).toEqual([]);
  });
});

const OPT_IN_MARK = '\u{1F510}'; // 🔐
const FAIL_CLOSED_MARK = '\u{1F512}'; // 🔒

const ROUTE_HEADING = /^### `(GET|POST|PUT|PATCH|DELETE) (\S+?)`$/;

type ApiEntry = { method: Method; path: string; notes: string };

/** Every `### METHOD /path` heading in API.md together with the paragraph that follows it. */
function apiEntries(api: string): ApiEntry[] {
  const blocks = api.split(/\n\s*\n/).map(block => block.trim()).filter(Boolean);
  const entries: ApiEntry[] = [];
  // Consecutive route headings (a group such as start/pause/resume) share the
  // one paragraph that follows the last of them.
  let pending: ApiEntry[] = [];
  const flush = (notes: string): void => {
    for (const entry of pending) entry.notes = notes;
    pending = [];
  };
  for (const block of blocks) {
    if (block.startsWith('### ')) {
      for (const line of block.split('\n')) {
        const heading = ROUTE_HEADING.exec(line);
        if (!heading) throw new Error(`docs/API.md: expected a route heading, got: ${line}`);
        const entry: ApiEntry = { method: heading[1] as Method, path: heading[2], notes: '' };
        entries.push(entry);
        pending.push(entry);
      }
      continue;
    }
    if (/^#{1,2} /.test(block)) flush('');
    else if (pending.length > 0) flush(block);
  }
  flush('');
  return entries;
}
