// Shared runtime primitives for the persisted background jobs (event
// ranges, address deep scans, watch ticks). The three job kinds keep their
// own tables and state machines, but they all need the same two things:
// a global concurrency cap that hands slots over FIFO, and a way for long
// synchronous stretches to yield to the API event loop.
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
