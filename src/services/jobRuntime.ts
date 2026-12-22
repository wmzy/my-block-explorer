export const yieldToEventLoop = (): Promise<void> =>
  new Promise<void>(resolve => setImmediate(resolve));

type JobSlots = {
  acquire(): Promise<void>;
  release(): void;
  activeCount(): number;
};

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
        next();
        return;
      }
      active = Math.max(0, active - 1);
    },
    activeCount: () => active,
  };
}

type RegisteredJob = {
  readonly kind: 'event-range' | 'address-scan';
  readonly id: string;
  abort(): void;
  readonly done: Promise<void>;
};

const registeredJobs = new Set<RegisteredJob>();

export function registerJob(job: RegisteredJob): () => void {
  registeredJobs.add(job);
  return () => {
    registeredJobs.delete(job);
  };
}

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
