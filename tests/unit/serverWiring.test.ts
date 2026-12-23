import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { request } from 'undici';

const mocks = vi.hoisted(() => ({
  reconcile: vi.fn(async (): Promise<void> => {}),
  sweep: vi.fn(async (): Promise<void> => {}),
  artifactScan: vi.fn(async (): Promise<void> => {}),
  apiFetch: vi.fn(
    async () =>
      new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  ),
  dbEnd: vi.fn(async () => {}),
  watchStart: vi.fn(),
  watchStop: vi.fn(),
  startReorg: vi.fn(),
  stopReorg: vi.fn(async () => {}),
  abortJobs: vi.fn(async () => {}),
  registerCloser: vi.fn(),
}));

vi.mock('@/api-app', () => ({
  default: { fetch: mocks.apiFetch },
  reconcileStartupState: mocks.reconcile,
  startStartupReorgSweep: mocks.sweep,
  API_ENDPOINT_DIRECTORY: ['/api/health'],
}));
vi.mock('@/database/drizzle', () => ({ db: { $client: { end: mocks.dbEnd } } }));
vi.mock('@/services/WatchService', () => ({
  watchService: { start: mocks.watchStart, stop: mocks.watchStop },
}));
vi.mock('@/services/reorgReconciler', () => ({
  startReorgReconciler: mocks.startReorg,
  stopReorgReconciler: mocks.stopReorg,
}));
vi.mock('@/services/jobRuntime', () => ({ abortAllJobs: mocks.abortJobs }));
vi.mock('@/services/selfDestruct', () => ({ registerSelfDestructCloser: mocks.registerCloser }));
vi.mock('@/services/ArtifactVerifyService', () => ({
  artifactVerifyService: { startupScan: mocks.artifactScan },
}));

const { createServer } = await import('@/server');
const { getRateLimitPosture } = await import('@/middleware/rate-limit');

type StartedServer = Awaited<ReturnType<typeof createServer>>;

const signalListenersBefore = {
  SIGTERM: process.listeners('SIGTERM'),
  SIGINT: process.listeners('SIGINT'),
};

const removeAddedSignalListeners = (): void => {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    for (const listener of process.listeners(signal)) {
      if (!signalListenersBefore[signal].includes(listener)) {
        process.removeListener(signal, listener);
      }
    }
  }
};

const started: StartedServer[] = [];

const awaitListening = async (server: StartedServer['server']): Promise<void> => {
  await vi.waitFor(() => expect(server.listening).toBe(true), { timeout: 5000 });
};

const portOf = (server: StartedServer['server']): number => {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Server has no TCP address');
  return address.port;
};

beforeEach(() => {
  vi.stubEnv('HTTP_PROXY', '');
  vi.stubEnv('HTTPS_PROXY', '');
  vi.stubEnv('ALL_PROXY', '');
  vi.stubEnv('ADMIN_TOKEN', '');
  vi.stubEnv('ENABLE_DEBUG_API', '');
  vi.stubEnv('ALLOWED_HOSTS', '');
  vi.stubEnv('SERVE_STATIC_DIR', '');
  mocks.reconcile.mockReset().mockImplementation(async () => {});
  mocks.sweep.mockReset().mockImplementation(async () => {});
  mocks.artifactScan.mockReset().mockImplementation(async () => {});
  mocks.dbEnd.mockClear();
  mocks.watchStop.mockClear();
  mocks.watchStart.mockClear();
  mocks.startReorg.mockClear();
  mocks.stopReorg.mockClear();
  mocks.abortJobs.mockClear();
});

afterEach(async () => {
  removeAddedSignalListeners();
  const served = started.splice(0);
  for (const { server } of served) {
    if (!server.listening) continue;
    if ('closeAllConnections' in server) server.closeAllConnections();
    await new Promise<void>(resolve => {
      server.close(() => resolve());
    });
  }
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('createServer — bind-address posture', () => {
  it('defaults an unset HOST to the loopback bind and the local posture', async () => {
    vi.stubEnv('HOST', undefined);
    const booted = await createServer({ port: 0 });
    started.push(booted);
    await awaitListening(booted.server);
    expect(getRateLimitPosture()).toBe('local');
    const address = booted.server.address() as AddressInfo;
    expect(address.address).toBe('127.0.0.1');
  });

  it('treats an empty HOST like unset instead of binding the wildcard interface', async () => {
    vi.stubEnv('HOST', '');
    const booted = await createServer({ port: 0 });
    started.push(booted);
    await awaitListening(booted.server);
    const address = booted.server.address() as AddressInfo;
    expect(address.address).toBe('127.0.0.1');
    expect(getRateLimitPosture()).toBe('local');
  });

  it('takes the exposed posture for a wildcard bind whatever ALLOWED_HOSTS says', async () => {
    vi.stubEnv('HOST', '0.0.0.0');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const booted = await createServer({ port: 0 });
    started.push(booted);
    await awaitListening(booted.server);
    expect(getRateLimitPosture()).toBe('exposed');
    warn.mockRestore();
  });
});

describe('createServer — boot ordering', () => {
  it('does not listen until the startup reconciliation has finished', async () => {
    let resolveReconcile!: () => void;
    mocks.reconcile.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          resolveReconcile = resolve;
        }),
    );
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const booting = createServer({ port: 0 });
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
    expect(mocks.sweep).not.toHaveBeenCalled();
    expect(mocks.artifactScan).not.toHaveBeenCalled();

    resolveReconcile();
    const booted = await booting;
    started.push(booted);
    await awaitListening(booted.server);
    await vi.waitFor(() => expect(mocks.sweep).toHaveBeenCalledTimes(1), { timeout: 5000 });
    await vi.waitFor(() => expect(mocks.artifactScan).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Server is running'));
    log.mockRestore();
  });

  it('listens even while the post-listen receipt sweep is still running', async () => {
    mocks.sweep.mockImplementationOnce(() => new Promise<void>(() => {}));
    const booted = await createServer({ port: 0 });
    started.push(booted);
    await awaitListening(booted.server);
    await vi.waitFor(() => expect(mocks.sweep).toHaveBeenCalledTimes(1), { timeout: 5000 });

    const response = await request(`http://127.0.0.1:${portOf(booted.server)}/api/health`);
    expect(response.statusCode).toBe(200);
    expect(await response.body.json()).toEqual({ status: 'ok' });
  });

  it('listens even while the initial artifact scan is still running', async () => {
    mocks.artifactScan.mockImplementationOnce(() => new Promise<void>(() => {}));
    const booted = await createServer({ port: 0 });
    started.push(booted);
    await awaitListening(booted.server);
    await vi.waitFor(() => expect(mocks.artifactScan).toHaveBeenCalledTimes(1), { timeout: 5000 });

    const response = await request(`http://127.0.0.1:${portOf(booted.server)}/api/health`);
    expect(response.statusCode).toBe(200);
    expect(await response.body.json()).toEqual({ status: 'ok' });
  });
});

describe('createServer — failed listen', () => {
  it('reports one actionable line, releases resources and exits non-zero', async () => {
    const blocker = createNetServer();
    blocker.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => blocker.once('listening', () => resolve()));
    const takenPort = (blocker.address() as AddressInfo).port;

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation((() => undefined) as never);

    try {
      const booted = await createServer({ port: takenPort });
      started.push(booted);

      await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1), { timeout: 5000 });

      expect(error).toHaveBeenCalledTimes(1);
      const line = String(error.mock.calls[0]?.[0] ?? '');
      expect(line).toContain(`:${takenPort}`);
      expect(line).toContain('already in use');
      expect(line).toContain(`lsof -i :${takenPort}`);
      expect(line).toContain('--port');
      expect(line).not.toContain('\n');
      expect(line).not.toContain('    at ');
      expect(mocks.watchStop).toHaveBeenCalled();
      expect(mocks.dbEnd).toHaveBeenCalled();
    } finally {
      exit.mockRestore();
      error.mockRestore();
      warn.mockRestore();
      await new Promise<void>(resolve => blocker.close(() => resolve()));
    }
  });
});
