#!/usr/bin/env node
/**
 * Consumer-view release smoke: pack the package, install the tarball with
 * plain npm in a temp directory OUTSIDE the repo, then boot the installed
 * CLI from a cwd that has no drizzle/ (and no dist/client) and fetch both
 * /api/health and the SPA at /.
 *
 * Guards the two release regressions that shipped in 1.5.2: a tarball that
 * omitted dist/client (the CLI silently served API-only) and migrations
 * resolved as ./drizzle against the caller's cwd (ENOENT from anywhere
 * but the repo root), plus missing prod dependencies that only fail when
 * devDependencies are omitted.
 *
 * Exits non-zero on any failure; always kills the server and removes the
 * temp tree, including on SIGINT/SIGTERM.
 */
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGE_NAME = 'my-block-explorer';

let child = null;
let tempRoot = null;

const cleanup = () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    try {
      child.kill('SIGKILL');
    } catch {
      // already gone
    }
  }
  child = null;
  if (tempRoot) {
    try {
      rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // best effort
    }
    tempRoot = null;
  }
};

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
]) {
  process.on(signal, () => {
    cleanup();
    process.exit(code);
  });
}

const fail = message => {
  console.error(`pack-smoke: FAIL: ${message}`);
  throw new Error(message);
};

const runSync = (command, args, options) => {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: 600_000,
    ...options,
  });
  if (result.error) fail(`${command} ${args.join(' ')} could not run: ${result.error.message}`);
  if (result.status !== 0) {
    fail(
      `${command} ${args.join(' ')} exited with ${result.status ?? result.signal}:\n` +
        `${result.stdout ?? ''}${result.stderr ?? ''}`,
    );
  }
  return result;
};

const freePort = () =>
  new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(error => (error ? reject(error) : resolvePort(port)));
    });
  });

const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms));

const stopChild = async () => {
  const proc = child;
  child = null;
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  proc.kill('SIGTERM');
  const exited = await Promise.race([
    once(proc, 'exit').then(() => true),
    sleep(10_000).then(() => false),
  ]);
  if (!exited && proc.exitCode === null && proc.signalCode === null) {
    proc.kill('SIGKILL');
    await Promise.race([once(proc, 'exit'), sleep(5_000)]);
  }
};

const main = async () => {
  // 1. The full build must be present: dist/server for the CLI and
  // dist/client for the SPA it serves.
  if (!existsSync(join(repoRoot, 'dist'))) {
    fail('dist/ does not exist — run `pnpm build` (vite build + tsup) before pack-smoke');
  }
  for (const [relative, label] of [
    ['dist/server/cli.js', 'server bundle'],
    ['dist/client/index.html', 'SPA build'],
  ]) {
    if (!existsSync(join(repoRoot, relative))) {
      fail(
        `dist/ is incomplete: ${relative} (${label}) is missing — run the full \`pnpm build\`, not \`build:server\``,
      );
    }
  }

  tempRoot = mkdtempSync(join(tmpdir(), 'mbe-pack-smoke-'));
  const consumerDir = join(tempRoot, 'consumer');
  mkdirSync(consumerDir);
  if (resolve(consumerDir).startsWith(repoRoot + sep) || resolve(consumerDir) === repoRoot) {
    fail(`temp dir ${consumerDir} must live outside the repo (${repoRoot})`);
  }
  writeFileSync(
    join(consumerDir, 'package.json'),
    JSON.stringify({ name: 'mbe-pack-smoke-consumer', private: true, version: '0.0.0' }),
  );

  // 2. Pack exactly what `files` ships.
  console.log('pack-smoke: npm pack');
  const pack = runSync('npm', ['pack', '--json', '--pack-destination', tempRoot], {
    cwd: repoRoot,
  });
  let tarball;
  try {
    const info = JSON.parse(pack.stdout);
    tarball = join(tempRoot, info[0].filename);
  } catch (error) {
    fail(`could not parse \`npm pack --json\` output: ${error.message}\n${pack.stdout}`);
  }
  if (!existsSync(tarball)) fail(`npm pack reported ${tarball} but it does not exist`);
  console.log(`pack-smoke: packed ${tarball}`);

  // 3. Consumer view: plain npm, prod deps only, in a directory outside the
  // repo (so pnpm's node_modules layout / hoisting cannot mask anything).
  console.log('pack-smoke: npm install --omit=dev');
  runSync(
    'npm',
    ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error', tarball],
    { cwd: consumerDir },
  );

  const cliPath = join(consumerDir, 'node_modules', PACKAGE_NAME, 'dist', 'server', 'cli.js');
  if (!existsSync(cliPath)) fail(`installed tarball is missing dist/server/cli.js (${cliPath})`);
  const installedDrizzle = join(consumerDir, 'node_modules', PACKAGE_NAME, 'drizzle');
  if (!existsSync(installedDrizzle)) {
    console.log('pack-smoke: WARNING: tarball ships no drizzle/ directory');
  }

  // 4. Boot from the consumer cwd — there is no ./drizzle here by design.
  const port = await freePort();
  const dbPath = join(tempRoot, 'db.db');
  const env = {
    ...process.env,
    DATABASE_URL: `duckdb://${dbPath}`,
    ADMIN_TOKEN: '',
    PORT: String(port),
    NODE_ENV: 'production',
  };
  delete env.SERVE_STATIC_DIR;
  delete env.FRONTEND_URL;

  console.log(`pack-smoke: booting cli.js on 127.0.0.1:${port} (cwd=${consumerDir})`);
  let log = '';
  const append = chunk => {
    log = (log + chunk.toString()).slice(-20_000);
  };
  child = spawn(process.execPath, [cliPath, '--no-open', '--port', String(port)], {
    cwd: consumerDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', append);
  child.stderr.on('data', append);

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 120_000;
  let healthOk = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      fail(
        `server exited before becoming healthy (exit=${child.exitCode} signal=${child.signalCode})\n${log}`,
      );
    }
    try {
      const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2_000) });
      if (res.status === 200) {
        healthOk = true;
        break;
      }
    } catch {
      // not listening yet
    }
    await sleep(250);
  }
  if (!healthOk) fail(`timed out waiting for GET /api/health on ${base}\n${log}`);

  const index = await fetch(`${base}/`);
  const contentType = index.headers.get('content-type') ?? '';
  const body = await index.text();
  if (index.status !== 200 || !contentType.includes('text/html')) {
    fail(
      `GET / returned ${index.status} content-type=${JSON.stringify(contentType)} (expected 200 text/html)\n${log}`,
    );
  }
  if (body.length === 0) fail(`GET / returned an empty body\n${log}`);
  console.log(`pack-smoke: OK — /api/health 200, GET / 200 ${contentType}`);
};

try {
  await main();
  await stopChild();
  cleanup();
  process.exit(0);
} catch (error) {
  await stopChild();
  cleanup();
  console.error(`pack-smoke: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
