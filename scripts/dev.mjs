#!/usr/bin/env node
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

void api;
