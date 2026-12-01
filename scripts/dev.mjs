#!/usr/bin/env node
// `pnpm dev` = the REAL explorer server + Vite behind one command.
//
// The server (src/cli.ts) owns DuckDB, migrations, startup reconciliation,
// the watch timer and the only HTTP stack there is; Vite owns HMR and
// proxies /api to it. This replaced the in-process Hono bridge, which
// buffered responses (SSE never streamed), skipped startup reconciliation
// and gave dev a different HTTP stack than production.
//
// Ordering: the API is started first and must answer /api/health before
// Vite starts, so the first page load can never race a booting backend.
// Shutdown kills both process groups (POSIX) so tsx's watch child never
// survives as a stray DuckDB opener.
import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const pnpm = isWindows ? 'pnpm.cmd' : 'pnpm';
const apiPort = process.env.API_PORT ?? '8201';
const healthUrl = `http://127.0.0.1:${apiPort}/api/health`;
const children = new Set();

let stopping = false;
const killTree = (child, signal) => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (!isWindows && child.pid !== undefined) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    // Already gone.
  }
};

const exit = code => {
  if (stopping) return;
  stopping = true;
  // Signal the DIRECT child only (pnpm forwards to tsx, which forwards to
  // the server node process). Both children stop on the direct signal
  // (verified), so the group is only used as the SIGKILL fallback below.
  // Note: pnpm/tsx still forward the signal twice, so the server tasks its
  // "second signal" fast-exit path instead of the graceful DB close. Dev
  // data is throwaway and DuckDB replays the WAL; the smoke-verified
  // production stop path (SIGTERM to dist/server/cli.js) stays graceful.
  for (const child of children) {
    try {
      child.kill('SIGTERM');
    } catch {
      // Already gone.
    }
  }
  const force = setTimeout(() => {
    for (const child of children) killTree(child, 'SIGKILL');
    process.exit(code);
  }, 5000);
  force.unref();
  const poll = setInterval(() => {
    if (children.size === 0) {
      clearInterval(force);
      clearInterval(poll);
      process.exit(code);
    }
  }, 100);
  poll.unref();
};

const spawnChild = (name, args, env) => {
  const child = spawn(pnpm, args, {
    stdio: 'inherit',
    env,
    detached: !isWindows,
  });
  children.add(child);
  child.on('exit', code => {
    children.delete(child);
    if (stopping) return;
    if (code !== 0) {
      console.error(`[dev] ${name} exited with code ${String(code)}`);
      exit(code ?? 1);
      return;
    }
    // A clean exit of either half ends the dev session (Ctrl-C lands here
    // after the signal handler already marked `stopping`).
    exit(0);
  });
  return child;
};

const waitForHealth = async () => {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (stopping) return false;
    try {
      const res = await fetch(healthUrl, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return true;
    } catch {
      // Not listening yet.
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  console.error(`[dev] API did not become healthy on ${healthUrl} within 60s.`);
  return false;
};

process.on('SIGTERM', () => exit(0));
process.on('SIGINT', () => exit(0));

const apiEnv = {
  ...process.env,
  // The API port is explicit (--port) and proxied. `PORT` keeps its old
  // meaning for the Vite child only, so `PORT=3005 pnpm dev` moves Vite.
};
const api = spawnChild('api', ['exec', 'tsx', 'watch', 'src/cli.ts', '--port', apiPort, '--no-open'], apiEnv);

const healthy = await waitForHealth();
if (!healthy) {
  exit(1);
} else if (!stopping) {
  const viteEnv = {
    ...process.env,
    API_PROXY_TARGET: process.env.API_PROXY_TARGET ?? `http://127.0.0.1:${apiPort}`,
  };
  spawnChild('vite', ['exec', 'vite'], viteEnv);
}

// `api` is only referenced so the linter/readers see the lifecycle owner;
// the exit handler above already drives shutdown.
void api;
