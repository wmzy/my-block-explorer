// Shared runtime primitives for the persisted background jobs (event
// ranges, address deep scans, watch ticks). The three job kinds keep their
// own tables and state machines, but they all need the same three things:
// a global concurrency cap that hands slots over FIFO, a way for long
// synchronous stretches to yield to the API event loop, and a registry the
// server can abort before closing DuckDB (a write into a closing handle is
// the one shutdown shape that cannot be retried).
export const yieldToEventLoop = (): Promise<void> =>
  new Promise<void>(resolve => setImmediate(resolve));

export type JobSlots = {
  acquire(): Promise<void>;
  release(): void;
  activeCount(): number;
};

/**
 * Counting semaphore with FIFO hand-off. `acquire` resolves immediately
 * while capacity remains; otherwise the caller waits in arrival order.
 * A release transfers the slot to the next waiter without dropping the
 * active count, so `activeCount` never exceeds `limit`.
 */
export function createJobSlots(limit: number): JobSlots {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(`createJobSlots: limit must be a positive integer, got ${String(limit)}`);
  }
  let active = 0;
  const waiters: Array<() => void> = [];
  return {
    acquire: async () => {
      if (active < limit) {
        active += 1;
        return;
      }
      await new Promise<void>(resolve => waiters.push(resolve));
    },
    release: () => {
      const next = waiters.shift();
      if (next !== undefined) {
        next(); // hand the slot over without changing the count
        return;
      }
      active = Math.max(0, active - 1);
    },
    activeCount: () => active,
  };
}

/**
 * A live persisted job. `abort` flags the walk; the walk itself owns the
 * checkpoint write and resolves `done` only after it has persisted its
 * close-out state (paused / error / completed), so awaiting `done` is the
 * contract that lets shutdown close DuckDB safely.
 */
export type RegisteredJob = {
  readonly kind: 'event-range' | 'address-scan';
  readonly id: string;
  abort(): void;
  readonly done: Promise<void>;
};

const registeredJobs = new Set<RegisteredJob>();

/** Register a live job; returns the idempotent unregister. */
export function registerJob(job: RegisteredJob): () => void {
  registeredJobs.add(job);
  return () => {
    registeredJobs.delete(job);
  };
}

export function activeJobCount(): number {
  return registeredJobs.size;
}

/**
 * Abort every live job and wait (bounded) for their close-out writes.
 * Never throws: a job whose abort handler misbehaves must not block the
 * others or the shutdown sequence.
 */
export async function abortAllJobs(timeoutMs = 3500): Promise<void> {
  const jobs = [...registeredJobs];
  if (jobs.length === 0) return;
  for (const job of jobs) {
    try {
      job.abort();
    } catch {
      // Best-effort: one bad handler must not strand the rest.
    }
  }
  const settled = Promise.allSettled(jobs.map(job => job.done));
  await Promise.race([
    settled,
    new Promise<void>(resolve => {
      const timer = setTimeout(resolve, timeoutMs);
      timer.unref?.();
    }),
  ]);
}
